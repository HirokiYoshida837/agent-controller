import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type AgentConfig = { command: string; args: string[] };
export type Config = { agents: Record<string, AgentConfig>; logDir: string };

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
  return { agents, logDir };
}

export const loadConfig = (path: string): Config => parseConfig(readFileSync(path, "utf8"));
