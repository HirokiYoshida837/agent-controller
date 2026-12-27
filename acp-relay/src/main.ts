#!/usr/bin/env node
import { parseArgs } from "node:util";
import { defaultConfigPath, loadConfig, type Config } from "./config.ts";
import { createFileExporter } from "./exporters/file.ts";
import { summarize } from "./processors/summary.ts";
import { relay } from "./relay.ts";

const USAGE = "usage: acp-relay --agent NAME [--config PATH]";

// 標準出力はACPの通信に使うので、acp-relay自身のエラーは標準エラーに出す
const complain = (text: string) => console.error(`acp-relay: ${text}`);
function fail(text: string, code: number): never {
  complain(text);
  process.exit(code);
}

function readOptions(): { agent: string; config: string } {
  try {
    const { values } = parseArgs({ options: { agent: { type: "string" }, config: { type: "string" } } });
    if (values.agent) return { agent: values.agent, config: values.config ?? defaultConfigPath };
  } catch (e) {
    fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return fail(USAGE, 2);
}

function readConfig(path: string): Config {
  try {
    return loadConfig(path);
  } catch (e) {
    return fail(`設定を読めません (${path}): ${(e as Error).message}`, 2);
  }
}

const options = readOptions();
const config = readConfig(options.config);
const agent = Object.hasOwn(config.agents, options.agent) ? config.agents[options.agent] : undefined;
if (!agent) fail(`設定に ${options.agent} がありません。使えるのは: ${Object.keys(config.agents).join(", ")}`, 2);

const log = createFileExporter(config.logDir, options.agent, (e) =>
  complain(`ログを書けません。中継は続けます: ${e.message}`),
);
try {
  const code = await relay(agent, (record) => {
    const summary = summarize(record);
    if (summary) log.write(summary);
  });
  await log.close();
  process.exit(code);
} catch (e) {
  fail(`${agent.command} を起動できません: ${(e as Error).message}`, 127);
}
