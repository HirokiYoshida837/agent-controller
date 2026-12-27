#!/usr/bin/env node
// acp-relay経由でエージェントに指示を1つ送り、返答を表示する。
// 標準出力には返答の本文だけを出し、途中経過と確認は標準エラーに出す。
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

const USAGE = `usage: ask.ts [options] <指示>
       echo <指示> | ask.ts [options]

  --agent NAME    設定ファイルにあるエージェントの名前 (既定: claude)
  --cwd DIR       エージェントの作業フォルダ (既定: 今のフォルダ)
  --mode MODE     セッションのモード。Claudeで毎回確認させるなら default
  --config PATH   acp-relayの設定ファイル
  --verbose       acp-relayとエージェントの標準エラーも表示する

Ctrl+Cで作業を止める。もう1度押すと強制終了する。`;

const note = (line: string) => process.stderr.write(line + "\n");
function fail(message: string, code: number): never {
  note(message);
  process.exit(code);
}

function readOptions() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        agent: { type: "string", default: "claude" },
        cwd: { type: "string", default: "." },
        mode: { type: "string" },
        config: { type: "string" },
        verbose: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (e) {
    return fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
}

const { values: options, positionals } = readOptions();
if (options.help) fail(USAGE, 0);
const instruction = (positionals.join(" ") || (process.stdin.isTTY ? "" : await text(process.stdin))).trim();
if (!instruction) fail(USAGE, 2);

const relayArgs = [join(import.meta.dirname, "../../acp-relay/src/main.ts"), "--agent", options.agent];
if (options.config) relayArgs.push("--config", options.config);
// Ctrl+Cはこのプロセスだけで受け、relayとエージェントには直接届かないようにする
const relay = spawn(process.execPath, relayArgs, {
  stdio: "pipe",
  windowsHide: true,
  detached: process.platform !== "win32",
});

let relayErrors = "";
relay.stderr.on("data", (chunk) => {
  if (options.verbose) process.stderr.write(chunk);
  else relayErrors = (relayErrors + chunk).slice(-4000);
});
relay.stdin.on("error", () => {}); // relayが先に終わった場合。close で処理する

let lastId = 0;
const waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
const send = (message: object) => relay.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const request = (method: string, params: object) =>
  new Promise<any>((resolve, reject) => {
    waiting.set(++lastId, { resolve, reject });
    send({ id: lastId, method, params });
  });

let finished = false;
relay.on("close", (code) => {
  if (finished) return;
  if (relayErrors) process.stderr.write(relayErrors);
  fail(`acp-relayが途中で終了しました (${code})`, 1);
});

let sessionId: string | undefined;
let cancelled = false;
const cancelling = new AbortController();
function cancel(): void {
  if (cancelled || !sessionId) {
    relay.kill();
    process.exit(130);
  }
  cancelled = true;
  note("\n停止しています…");
  send({ method: "session/cancel", params: { sessionId } });
  cancelling.abort();
}
process.on("SIGINT", cancel);

type PermissionOption = { optionId: string; name: string; kind: string };
async function askPermission(params: any): Promise<object> {
  const choices: PermissionOption[] = params.options ?? [];
  note(`\n[確認] ${params.toolCall?.title ?? "操作の許可"}`);
  if (!process.stdin.isTTY) {
    const reject = choices.find((o) => o.kind === "reject_once");
    note("  端末から回答できないため、拒否しました");
    return reject ? { outcome: "selected", optionId: reject.optionId } : { outcome: "cancelled" };
  }
  choices.forEach((o, i) => note(`  ${i + 1}. ${o.name}`));
  const prompt = createPrompt({ input: process.stdin, output: process.stderr });
  prompt.on("SIGINT", cancel);
  try {
    while (true) {
      const chosen = choices[Number(await prompt.question("番号: ", { signal: cancelling.signal })) - 1];
      if (chosen) return { outcome: "selected", optionId: chosen.optionId };
    }
  } catch {
    return { outcome: "cancelled" }; // 回答する前に停止された
  } finally {
    prompt.close();
  }
}

// 確認が重なっても、1つずつ尋ねる
let asking: Promise<void> = Promise.resolve();
createInterface({ input: relay.stdout }).on("line", (line) => {
  const m = JSON.parse(line);
  if (typeof m.method !== "string") {
    const waiter = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) waiter?.reject(new Error(m.error.message ?? JSON.stringify(m.error)));
    else waiter?.resolve(m.result);
  } else if (m.method === "session/request_permission") {
    asking = asking.then(async () => {
      const outcome = cancelled ? { outcome: "cancelled" } : await askPermission(m.params);
      send({ id: m.id, result: { outcome } });
    });
  } else if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: "Method not found" } });
  else if (m.method === "session/update") {
    const update = m.params?.update;
    if (update?.sessionUpdate === "agent_message_chunk" && update.content?.type === "text")
      process.stdout.write(update.content.text);
    else if (update?.sessionUpdate === "tool_call") note(`\n[実行] ${update.title}`);
  }
});

try {
  await request("initialize", {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: "agent-controller-ask", version: "0.0.0" },
  });
  const session = await request("session/new", { cwd: resolve(options.cwd), mcpServers: [] });
  sessionId = session.sessionId;
  if (options.mode) await request("session/set_mode", { sessionId, modeId: options.mode });
  const { stopReason } = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: instruction }] });
  process.stdout.write("\n");
  if (stopReason !== "end_turn") {
    note(`[終了] ${stopReason}`);
    process.exitCode = stopReason === "cancelled" ? 130 : 1;
  }
} catch (e) {
  note(`エラー: ${(e as Error).message}`);
  process.exitCode = 1;
}
finished = true;
relay.stdin.end(); // relayとエージェントは、入力が閉じると終わる
