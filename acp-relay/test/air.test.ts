import type { InfoEvent, OpenRequest, StatusEvent } from "agent-controller-core";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createHub } from "../../status-hub/src/server.ts";
import { AirSource } from "../src/sources/air.ts";
import { receiveOpenRequests } from "../src/sources/open-requests.ts";

const fake = join(import.meta.dirname, "fake-air-ide.ts");
const item = (resource: string, agentSessionId: string | undefined, activity: string, group?: string) => ({
  resource, title: "題名", status: 1, modifiedAt: "2026-12-28T00:00:00.000Z",
  _meta: { "x-air-ij": { agentSessionId, activity, projectDirectory: "C:/app", group: group && { id: "g", name: group, assignedAt: 0 } } },
});

function setup(t: TestContext, first: string) {
  const dir = mkdtempSync(join(tmpdir(), "air-source-"));
  const path = join(dir, "list.json");
  const save = (...items: object[]) => writeFileSync(path, JSON.stringify({ items }));
  writeFileSync(path, first);
  const events: InfoEvent[] = [];
  const errors: string[] = [];
  const states: string[] = [];
  const close = async () => {};
  const exporters = {
    info: { export: (e: InfoEvent) => void events.push(e), close },
    status: { export: (e: StatusEvent) => void states.push(`${e.sessionId} ${e.state}`), close },
  };
  const source = new AirSource("claude", exporters, (e) => errors.push(e.message), { command: process.execPath, args: [fake, path] });
  t.after(async () => {
    await source.close();
    rmSync(dir, { recursive: true, maxRetries: 5 });
  });
  const until = async (done: () => boolean) => {
    while (!done()) await new Promise((r) => setTimeout(r, 10));
  };
  const open = (sessionId: string) => source.accept({ at: "", from: "agent", message: { id: 1, result: { sessionId } } });
  return { path, source, save, events, states, errors, until, open };
}

test("情報の変化だけを出す", { timeout: 15_000 }, async (t) => {
  const { save, events, errors, until } = setup(t, '{"items":[]}');
  save(item("a", "s1", "UNREAD"));
  await until(() => events.length === 1);
  save(item("a", undefined, "READY")); // sessionIdが一時的に消えても、同じセッションとして扱う
  await until(() => events.length === 2);
  save(item("a", "s1", "PROCESSING")); // 未読でないことは変わらないので、何も出さない
  await new Promise((r) => setTimeout(r, 600));
  save(item("a", "s1", "READY", "G"));
  await until(() => events.length === 3);
  const group = { id: "g", name: "G", assignedAt: "1970-01-01T00:00:00.000Z" };
  assert.deepEqual(events.map(({ at, ...e }) => e), [
    { agent: "claude", sessionId: "s1", unread: true, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", unread: false, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", unread: false, title: "題名", group },
  ]);
  assert.deepEqual(errors, []);
});

test("中継していないセッションの状態を出し、なくなったら終わらせる", { timeout: 15_000 }, async (t) => {
  const { source, save, events, states, until, open } = setup(t, '{"items":[]}');
  open("relayed");
  const error = { ...item("e", "e", "READY"), status: 1 | 2 };
  const readError = { ...item("f", "f", "READY"), status: 1 | 2 | 32 };
  save(item("a", "a", "PROCESSING"), item("d", "d", "DRAFT"), item("r", "relayed", "PROCESSING"), error, readError);
  await until(() => events.length === 5);
  assert.deepEqual(states.splice(0), ["a running", "e error", "f idle"]);
  save(item("a", "a", "UNREAD"), item("r", "relayed", "READY"), error);
  await until(() => states.length === 2);
  assert.deepEqual(states.splice(0), ["a done", "f ended"]);

  const archived = { ...item("x", "x", "READY"), status: 1 | 32 | 64 };
  save(item("a", "a", "READY"), item("r", "relayed", "READY"), { ...error, status: 1 | 2 | 64 }, archived);
  await until(() => states.length === 2);
  assert.deepEqual(states.splice(0), ["a idle", "e ended"]); // アーカイブしたら終わらせ、済んだものは出さない

  // 中継していたものも、閉じたらここから出す
  source.accept({ at: "", from: "client", message: { id: 2, method: "session/close", params: { sessionId: "relayed" } } });
  await until(() => states.length === 1);
  assert.deepEqual(states.splice(0), ["relayed idle"]);
  await source.close();
  assert.deepEqual(states.sort(), ["a ended", "relayed ended"]);
});

test("一覧にあるセッションを、Airでのidで開く", { timeout: 15_000 }, async (t) => {
  const { path, source, save, events, errors, until } = setup(t, '{"items":[]}');
  save(item("a", "s1", "READY"));
  await until(() => events.length === 1);
  await source.open("知らないもの");
  assert.equal(existsSync(`${path}.opened`), false);
  await source.open("s1");
  assert.equal(readFileSync(`${path}.opened`, "utf8"), "a");
  assert.deepEqual(errors, []);
});

test("status-hubが止まっていても、つながった後の頼みを受け取る", { timeout: 15_000 }, async (t) => {
  const hub = createHub(() => {});
  const listen = (port: number) => new Promise<void>((r) => hub.listen(port, "127.0.0.1", r));
  await listen(0);
  const { port } = hub.address() as AddressInfo;
  await new Promise((r) => hub.close(r));
  const url = `http://127.0.0.1:${port}`;
  const got: OpenRequest[] = [];
  const stop = new AbortController();
  const receiving = receiveOpenRequests(`${url}/status/stream`, (r) => got.push(r), stop.signal);
  const late = createHub(() => {});
  await new Promise<void>((r) => late.listen(port, "127.0.0.1", r));
  t.after(() => late.close());
  const post = (path: string, body: object) => fetch(url + path, { method: "POST", body: JSON.stringify(body) });
  const session = { agent: "claude", sessionId: "s1" };
  await post("/status", { ...session, cwd: null, state: "done", at: "2026-12-28T00:00:00.000Z" });
  while (got.length === 0) {
    await post("/open", session); // つながるまでに流れたものは届かない
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.deepEqual(got[0], session);
  stop.abort();
  await receiving;
});

test("IDEに断られたら、1度だけ知らせてやめる", { timeout: 15_000 }, async (t) => {
  const { errors, events, until, open } = setup(t, "refuse");
  await until(() => errors.length > 0);
  open("s1");
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual([errors, events], [["air-ideがIDEに断られました"], []]);
});
