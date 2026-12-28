import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import type { InfoEvent, SessionGroup, SessionInfo } from "agent-controller-core";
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

/**
 * JetBrains Airから、未読かどうか、タイトル、グループを受け取る。
 *
 * どれもACPのメッセージだけでは分からないので、processorでは扱えない。そこで air-ide を2通りに使う。
 *
 * 1. `session list --watch` を起動したままにし、何か出力されたら「変化があった」という合図とみなす
 * 2. 合図が来たら `session list --json` で今の一覧を取り、前と変わったものだけを出す
 *
 * 中継したメッセージは、このacp-relayが受け持つセッションのidを知るためだけに使う。
 */
export class AirSource implements Pipeline {
  #agent: string;
  #exporter: Exporter<InfoEvent>;
  #report: ReportError;
  #airIde: Command;
  #stopped = false;
  #watch: ChildProcess | null = null;
  #restartTimer: NodeJS.Timeout | undefined;
  #refreshTimer: NodeJS.Timeout | undefined;
  #refreshing: Promise<void> | null = null;

  /** このacp-relayが中継しているセッション */
  #sessionIds = new Set<string>();
  /** Airでのid -> ACPのsessionId。一覧からsessionIdが一時的に消えることがあるので覚えておく */
  #known = new Map<string, string>();
  /** 最後に出した情報。比べやすいようにJSONで持つ */
  #sent = new Map<string, string>();

  constructor(
    agent: string,
    exporter: Exporter<InfoEvent>,
    report: ReportError,
    airIde: Command = { command: "air-ide", args: [] },
  ) {
    this.#agent = agent;
    this.#exporter = exporter;
    this.#report = report;
    this.#airIde = airIde;
    this.#startWatch();
  }

  accept({ message }: AcpRecord): void {
    const { params, result } = Object(message);
    for (const id of [params?.sessionId, result?.sessionId]) {
      if (typeof id !== "string" || this.#sessionIds.has(id)) continue;
      this.#sessionIds.add(id);
      this.#requestRefresh();
    }
  }

  /**
   * このacp-relayが中継しているセッションなら、Airの画面で開く。
   * Airでフォルダとして追加しただけのプロジェクトのものは、air-ideが成功と返しても開かないことがある。
   */
  async open(sessionId: string): Promise<void> {
    const resource = [...this.#known].findLast(([, id]) => id === sessionId)?.[0];
    if (this.#stopped || resource === undefined || !this.#sessionIds.has(sessionId)) return;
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
    await this.#exporter.close();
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
      for (const item of JSON.parse(stdout).items) this.#compare(item);
    } catch (e) {
      if (!this.#stopped) this.#report(e as Error);
    }
  }

  #compare(item: any): void {
    const air = item?._meta?.["x-air-ij"];
    if (typeof air?.agentSessionId === "string") this.#known.set(item.resource, air.agentSessionId);
    const sessionId = this.#known.get(item?.resource);
    if (sessionId === undefined || !this.#sessionIds.has(sessionId)) return;

    const info: SessionInfo = {
      unread: air?.activity === "UNREAD",
      title: item.title ?? null,
      group: toGroup(air?.group),
    };
    const json = JSON.stringify(info);
    if (json === this.#sent.get(sessionId)) return;
    this.#sent.set(sessionId, json);
    this.#exporter.export({ agent: this.#agent, sessionId, ...info, at: new Date().toISOString() });
  }
}
