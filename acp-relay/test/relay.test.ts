import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createHub } from "../../status-hub/src/server.ts";
import { parseConfig } from "../src/config.ts";

const main = join(import.meta.dirname, "../src/main.ts");
const fake = join(import.meta.dirname, "fake-agent.ts");
const input = [
  { id: 1, method: "session/new", params: { cwd: "/secret/path", mcpServers: [{ env: [{ name: "K", value: "TOKEN" }] }] } },
  { id: 2, method: "session/prompt", params: { sessionId: "s1", prompt: [{ type: "text", text: "秘密の指示" }] } },
].map((m) => JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n").join("");

function run(args: string[]) {
  const p = spawn(process.execPath, args);
  const out: Buffer[] = [];
  let err = "";
  p.stdout.on("data", (d) => out.push(d));
  p.stderr.on("data", (d) => (err += d));
  p.stdin.on("error", () => {});
  p.stdin.end(input);
  return new Promise<{ code: number | null; out: Buffer; err: string }>((resolve) =>
    p.on("close", (code) => resolve({ code, out: Buffer.concat(out), err })),
  );
}

function setup(t: TestContext, extra: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), "acp-relay-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const config = join(dir, "config.json");
  const logDir = join(dir, "logs");
  const agents = { fake: { command: process.execPath, args: [fake] }, missing: { command: "no-such-command" } };
  writeFileSync(config, JSON.stringify({ agents, logDir, ...extra }));
  return { config, logDir };
}

test("直接つないだ場合と同じ出力と終了コードになり、要約だけが記録される", async (t) => {
  const { config, logDir } = setup(t, { logs: { messages: "all" } });
  const direct = await run([fake]);
  const relayed = await run([main, "--agent", "fake", "--config", config]);
  assert.ok(relayed.out.equals(direct.out));
  assert.equal(relayed.code, 3);
  assert.equal(relayed.err, "");

  const files = readdirSync(logDir).filter((f) => f.endsWith(".jsonl"));
  assert.equal(files.length, 1);
  const text = readFileSync(join(logDir, files[0]!), "utf8");
  assert.doesNotMatch(text, /秘密|secret|TOKEN/);
  const rows = text.trim().split("\n").map((l) => JSON.parse(l));
  const pick = (from: string) => rows.filter((r) => r.from === from).map(({ at, from, ...rest }) => rest);
  assert.deepEqual(pick("client"), [
    { type: "request", id: 1, method: "session/new" },
    { type: "request", id: 2, method: "session/prompt", sessionId: "s1" },
  ]);
  assert.deepEqual(pick("agent"), [
    { type: "response", id: 1, method: "session/new", sessionId: "s1" },
    { type: "notification", method: "session/update", sessionId: "s1", update: "agent_message_chunk" },
    { type: "response", id: 2, method: "session/prompt", stopReason: "end_turn" },
  ]);

  const statusDir = join(logDir, "status");
  const status = readFileSync(join(statusDir, readdirSync(statusDir)[0]!), "utf8").trim().split("\n");
  assert.deepEqual(status.map((l) => JSON.parse(l).state), ["running", "done", "ended"]);
});

test("ログを書けなくても中継する", async (t) => {
  const { config } = setup(t, { logDir: join(fake, "logs") }); // ファイルの下にはフォルダを作れない
  const direct = await run([fake]);
  const relayed = await run([main, "--agent", "fake", "--config", config]);
  assert.ok(relayed.out.equals(direct.out));
  assert.equal(relayed.code, 3);
  assert.match(relayed.err, /messages の出力に失敗しました/);
});

test("ログを両方オフにすると、何も作らずに中継する", async (t) => {
  const { config, logDir } = setup(t, { logs: { messages: "off", status: false } });
  const relayed = await run([main, "--agent", "fake", "--config", config]);
  assert.equal(relayed.code, 3);
  assert.equal(existsSync(logDir), false);
});

test("状態をstatus-hubに送り、終わるときの ended まで届く", async (t) => {
  const states: string[] = [];
  const hub = createHub((e) => states.push(`${e.agent} ${e.state}`));
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  t.after(() => hub.close());
  const { config } = setup(t, { statusHub: `http://127.0.0.1:${(hub.address() as AddressInfo).port}/status` });
  const relayed = await run([main, "--agent", "fake", "--config", config]);
  assert.equal(relayed.err, "");
  assert.deepEqual(states, ["fake running", "fake done", "fake ended"]);
});

test("status-hubが動いていなくても中継する", async (t) => {
  const { config } = setup(t, { statusHub: "http://127.0.0.1:1/status" });
  const direct = await run([fake]);
  const relayed = await run([main, "--agent", "fake", "--config", config]);
  assert.ok(relayed.out.equals(direct.out));
  assert.equal(relayed.code, 3);
  assert.match(relayed.err, /statusHub の出力に失敗しました/);
});

test("起動できないときは理由を標準エラーに出し、標準出力には何も出さない", async (t) => {
  const { config } = setup(t);
  for (const [args, code, message] of [
    [["--agent", "missing", "--config", config], 127, /起動できません/],
    [["--agent", "other", "--config", config], 2, /使えるのは: fake, missing/],
    [["--agent", "fake", "--config", config + "x"], 2, /設定を読めません/],
    [[], 2, /usage/],
  ] as const) {
    const r = await run([main, ...args]);
    assert.equal(r.code, code);
    assert.match(r.err, message);
    assert.equal(r.out.length, 0);
  }
});

test("設定の誤りを見つける", () => {
  assert.throws(() => parseConfig("{}"), /agents がありません/);
  assert.throws(() => parseConfig('{"agents":{"a/b":{"command":"x"}}}'), /名前/);
  assert.throws(() => parseConfig('{"agents":{"a":{}}}'), /command/);
  assert.throws(() => parseConfig('{"agents":{"a":{"command":"x","args":[1]}}}'), /args/);
  assert.throws(() => parseConfig('{"agents":{},"logs":{"messages":"none"}}'), /logs.messages/);
  assert.throws(() => parseConfig('{"agents":{},"logs":{"status":"off"}}'), /logs.status/);
  assert.throws(() => parseConfig('{"agents":{},"statusHub":"localhost:4700"}'), /statusHub/);
  assert.throws(() => parseConfig('{"agents":{},"airInfo":true}'), /airInfo/);
  assert.equal(parseConfig('{"agents":{}}').airInfo, false);
});
