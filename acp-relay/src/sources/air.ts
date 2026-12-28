import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import type { InfoEvent, SessionGroup, SessionInfo, SessionState, StatusEvent } from "agent-controller-core";
import type { AcpRecord, Exporter, ReportError } from "../pipeline/interfaces.ts";
import type { Pipeline } from "../pipeline/pipeline.ts";

const run = promisify(execFile);

/** 合図をまとめる時間。Airは1つの変化で何度も合図を出すことがある */
const GATHER_MS = 300;
const RESTART_MS = 5000;
const LIST_TIMEOUT_MS = 5000;
const OPEN_TIMEOUT_MS = 10_000;
/** air-ideが、IDEに断られたときの終了コード。繰り返しても通らない */
const REFUSED = 3;

export type Command = { command: string; args: string[] };

/** Airがacp-relayを起動したときだけ、鍵が環境変数で渡される。air-ideにはそのまま引き継がれる */
export const startedByAir = (): boolean => Boolean(process.env.AIR_CLI_ACCESS && process.env.AIR_CLI_SOCKET);

function toGroup(raw: any): SessionGroup | null {
  if (typeof raw?.id !== "string" || typeof raw.name !== "string") return null;
  return { id: raw.id, name: raw.name, assignedAt: new Date(raw.assignedAt ?? 0).toISOString() };
}

const STATES: Record<string, SessionState> = {
  PROCESSING: "running",
  NEEDS_INPUT: "needs_input",
  UNREAD: "done",
  READY: "idle", // 終わって、読んだ
};
/** Airのstatusは値の足し合わせ。2がエラー、32が既読、64がアーカイブ済みを表す */
const ERROR_BIT = 2;
const READ_BIT = 32;
const ARCHIVED_BIT = 64;

/** 下書きはまだセッションとして扱わないので null */
function toState(activity: unknown, status: number): SessionState | null {
  if (activity === "DRAFT") return null;
  if (status & ERROR_BIT && !(status & READ_BIT)) return "error";
  return STATES[String(activity)] ?? "unknown";
}

export type AirExporters = { info: Exporter<InfoEvent>; status: Exporter<StatusEvent> };

/** このメッセージが通ったセッションの状態は、StatusProcessorが出す */
const RELAYING = new Set(["session/load", "session/resume", "session/prompt"]);
const CLOSING = new Set(["session/close", "session/delete"]);

/**
 * JetBrains Airから、アーカイブしていない全セッションの未読、タイトル、グループと、状態を受け取る。
 *
 * 未読などはACPのメッセージだけでは分からない。まだ開いていないセッションや、acp-relayを通さない
 * セッションは、状態も分からない。どちらもprocessorでは扱えないので、air-ide を2通りに使う。
 *
 * 1. `session list --watch` を起動したままにし、何か出力されたら「変化があった」という合図とみなす
 * 2. 合図が来たら `session list --json` で今の一覧を取り、前と変わったものだけを出す
 *
 * 中継しているセッションの状態は、ACPのほうが速くて細かいので、ここからは出さない。
 * 中継したメッセージは、それを見分けるためだけに使う。
 */
export class AirSource implements Pipeline {
  #agent: string;
  #exporters: AirExporters;
  #report: ReportError;
  #airIde: Command;
  #stopped = false;
  #watch: ChildProcess | null = null;
  #restartTimer: NodeJS.Timeout | undefined;
  #refreshTimer: NodeJS.Timeout | undefined;
  #refreshing: Promise<void> | null = null;

  /** このacp-relayが中継しているセッション */
  #relayed = new Set<string>();
  /** Airでのid -> ACPのsessionId。一覧からsessionIdが一時的に消えることがあるので覚えておく */
  #known = new Map<string, string>();
  /** sessionId -> 最後に出した情報。比べやすいようにJSONで持つ */
  #sentInfo = new Map<string, string>();
  /** sessionId -> 最後に出した状態 */
  #sentStatus = new Map<string, StatusEvent>();

  constructor(
    agent: string,
    exporters: AirExporters,
    report: ReportError,
    airIde: Command = { command: "air-ide", args: [] },
  ) {
    this.#agent = agent;
    this.#exporters = exporters;
    this.#report = report;
    this.#airIde = airIde;
    this.#startWatch();
  }

  accept({ message }: AcpRecord): void {
    const { method, params, result } = Object(message);
    if (typeof result?.sessionId === "string") this.#relayed.add(result.sessionId);
    if (RELAYING.has(method)) this.#relayed.add(params?.sessionId);
    if (CLOSING.has(method)) {
      // 閉じてもAirの一覧には残るので、以後はここから出す
      this.#relayed.delete(params?.sessionId);
      this.#sentInfo.delete(params?.sessionId);
      this.#sentStatus.delete(params?.sessionId);
      this.#requestRefresh();
    }
  }

  /**
   * Airの一覧にあるセッションなら、画面で開く。
   * Airでフォルダとして追加しただけのプロジェクトのものは、air-ideが成功と返しても開かないことがある。
   */
  async open(sessionId: string): Promise<void> {
    const resource = [...this.#known].findLast(([, id]) => id === sessionId)?.[0];
    if (this.#stopped || resource === undefined) return;
    try {
      const { command, args } = this.#airIde;
      await run(command, [...args, "session", "open", resource], { timeout: OPEN_TIMEOUT_MS, windowsHide: true });
    } catch (e) {
      if (!this.#stopped) this.#report(e as Error);
    }
  }

  async close(): Promise<void> {
    this.#stop();
    await this.#refreshing;
    for (const sessionId of this.#sentStatus.keys()) this.#end(sessionId);
    await Promise.all([this.#exporters.info.close(), this.#exporters.status.close()]);
  }

  #stop(): void {
    this.#stopped = true;
    clearTimeout(this.#restartTimer);
    clearTimeout(this.#refreshTimer);
    this.#watch?.kill();
  }

  #startWatch(): void {
    const { command, args } = this.#airIde;
    const watch = spawn(command, [...args, "--timeout", "86400", "session", "list", "--watch"], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    this.#watch = watch;
    watch.stdout.on("data", () => this.#requestRefresh());
    watch.on("error", (e) => this.#giveUp(e)); // air-ideが見つからない
    watch.on("close", (code) => {
      if (this.#stopped) return;
      if (code === REFUSED) this.#giveUp(new Error("air-ideがIDEに断られました"));
      else this.#restartTimer = setTimeout(() => this.#startWatch(), RESTART_MS);
    });
  }

  #giveUp(error: Error): void {
    if (this.#stopped) return;
    this.#stop();
    this.#report(error);
  }

  /** 少し待ってから一覧を取る。待っている間に来た合図は1回にまとめる */
  #requestRefresh(): void {
    if (this.#stopped || this.#refreshTimer) return;
    this.#refreshTimer = setTimeout(async () => {
      await this.#refreshing; // 前の取得が長引いていれば、終わるのを待つ
      this.#refreshTimer = undefined;
      if (!this.#stopped) this.#refreshing = this.#refresh();
    }, GATHER_MS);
  }

  /** 失敗しても例外は投げない。次の合図でまた試す */
  async #refresh(): Promise<void> {
    try {
      const { command, args } = this.#airIde;
      const { stdout } = await run(command, [...args, "session", "list", "--json"], {
        timeout: LIST_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      });
      const items = JSON.parse(stdout).items.filter((item: any) => !(Number(item?.status) & ARCHIVED_BIT));
      const listed = new Set(items.map((item: any) => this.#compare(item)));
      // アーカイブや削除で、一覧からなくなったもの
      for (const sessionId of this.#sentStatus.keys()) if (!listed.has(sessionId)) this.#end(sessionId);
    } catch (e) {
      if (!this.#stopped) this.#report(e as Error);
    }
  }

  /** 前と変わっていれば出す。ACPのsessionIdを返す。まだなければ undefined */
  #compare(item: any): string | undefined {
    const air = item?._meta?.["x-air-ij"];
    if (typeof air?.agentSessionId === "string") this.#known.set(item.resource, air.agentSessionId);
    const sessionId = this.#known.get(item?.resource);
    if (sessionId === undefined) return;

    const info: SessionInfo = {
      unread: air?.activity === "UNREAD",
      title: item.title ?? null,
      group: toGroup(air?.group),
    };
    const json = JSON.stringify(info);
    if (json !== this.#sentInfo.get(sessionId)) {
      this.#sentInfo.set(sessionId, json);
      this.#exporters.info.export({ agent: this.#agent, sessionId, ...info, at: new Date().toISOString() });
    }

    const state = toState(air?.activity, Number(item.status));
    const at = item.modifiedAt;
    const last = this.#sentStatus.get(sessionId);
    if (state && !this.#relayed.has(sessionId) && (last?.state !== state || last.at !== at)) {
      const status = { agent: this.#agent, sessionId, cwd: air?.projectDirectory ?? null, state, at };
      this.#sentStatus.set(sessionId, status);
      this.#exporters.status.export(status);
    }
    return sessionId;
  }

  #end(sessionId: string): void {
    const last = this.#sentStatus.get(sessionId);
    if (!last) return;
    this.#sentStatus.delete(sessionId);
    this.#sentInfo.delete(sessionId);
    this.#exporters.status.export({ ...last, state: "ended", at: new Date().toISOString() });
  }
}
