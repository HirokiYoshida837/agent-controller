import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SummaryLevel } from "./processors/summary.ts";

export type AgentConfig = { command: string; args: string[] };
export type LogConfig = {
  /** メッセージの要約 */
  messages: "off" | SummaryLevel;
  /** 状態の変化 */
  status: boolean;
};
export type Config = {
  agents: Record<string, AgentConfig>;
  logDir: string;
  logs: LogConfig;
  statusHub: string | null;
  /** JetBrains Airから未読、タイトル、グループを受け取り、statusHubに送る */
  airInfo: boolean;
};

const home = join(homedir(), ".agent-controller");
export const defaultConfigPath = join(home, "config.json");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseConfig(text: string): Config {
  const raw: unknown = JSON.parse(text);
  if (!isObject(raw) || !isObject(raw.agents)) throw new Error("agents がありません");
  const agents: Config["agents"] = {};
  for (const [name, agent] of Object.entries(raw.agents)) {
    // 名前はログのファイル名にも使う
    if (!/^[\w-]+$/.test(name)) throw new Error(`agents の名前に使えるのは英数字、_、- だけです: ${name}`);
    if (!isObject(agent) || typeof agent.command !== "string") throw new Error(`agents.${name}.command がありません`);
    const args = agent.args ?? [];
    if (!Array.isArray(args) || !args.every((a) => typeof a === "string"))
      throw new Error(`agents.${name}.args は文字列の配列にしてください`);
    agents[name] = { command: agent.command, args };
  }
  const logDir = raw.logDir ?? join(home, "logs");
  if (typeof logDir !== "string") throw new Error("logDir は文字列にしてください");
  const { airInfo = false } = raw;
  if (typeof airInfo !== "boolean") throw new Error("airInfo は true か false にしてください");
  const statusHub = parseStatusHub(raw.statusHub);
  if (airInfo && !statusHub) throw new Error("airInfo を使うには statusHub も書いてください");
  return { agents, logDir, logs: parseLogs(raw.logs ?? {}), statusHub, airInfo };
}

/** 状態の送り先のURL。省略したときは送らない */
function parseStatusHub(raw: unknown): string | null {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !/^https?:$/.test(URL.parse(raw)?.protocol ?? ""))
    throw new Error("statusHub は http:// か https:// で始まるURLにしてください");
  return raw;
}

function parseLogs(raw: unknown): LogConfig {
  if (!isObject(raw)) throw new Error("logs はオブジェクトにしてください");
  const { messages = "main", status = true } = raw;
  if (messages !== "off" && messages !== "main" && messages !== "all")
    throw new Error('logs.messages は "off"、"main"、"all" のどれかにしてください');
  if (typeof status !== "boolean") throw new Error("logs.status は true か false にしてください");
  return { messages, status };
}

export const loadConfig = (path: string): Config => parseConfig(readFileSync(path, "utf8"));
