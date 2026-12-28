import type { InfoEvent, OpenRequest } from "agent-controller-core";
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
  resource, title: "題名", _meta: { "x-air-ij": { agentSessionId, activity, group: group && { id: "g", name: group, assignedAt: 0 } } },
});

function setup(t: TestContext, first: string) {
  const dir = mkdtempSync(join(tmpdir(), "air-source-"));
  const path = join(dir, "list.json");
  const save = (...items: object[]) => writeFileSync(path, JSON.stringify({ items }));
  writeFileSync(path, first);
  const events: InfoEvent[] = [];
  const errors: string[] = [];
  const exporter = { export: (e: InfoEvent) => void events.push(e), close: async () => {} };
  const source = new AirSource("claude", exporter, (e) => errors.push(e.message), { command: process.execPath, args: [fake, path] });
  t.after(async () => {
    await source.close();
    rmSync(dir, { recursive: true, maxRetries: 5 });
  });
  const until = async (done: () => boolean) => {
    while (!done()) await new Promise((r) => setTimeout(r, 10));
  };
  const open = (sessionId: string) => source.accept({ at: "", from: "agent", message: { id: 1, result: { sessionId } } });
  return { path, source, save, events, errors, until, open };
}

test("中継しているセッションの、情報の変化だけを出す", { timeout: 15_000 }, async (t) => {
  const { save, events, errors, until, open } = setup(t, '{"items":[]}');
  open("s1");
  save(item("a", "s1", "UNREAD"), item("b", "他のacp-relayのもの", "UNREAD"));
  await until(() => events.length === 1);
  save(item("a", undefined, "READY")); // sessionIdが一時的に消えても、同じセッションとして扱う
  await until(() => events.length === 2);
  save(item("a", "s1", "PROCESSING")); // 未読でないことは変わらないので、何も出さない
  await new Promise((r) => setTimeout(r, 600));
  save(item("a", "s1", "READY", "G"));
  await until(() => events.length === 3);
  assert.deepEqual(events.map(({ at, ...e }) => e), [
    { agent: "claude", sessionId: "s1", unread: true, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", unread: false, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", unread: false, title: "題名", group: { id: "g", name: "G", assignedAt: "1970-01-01T00:00:00.000Z" } },
  ]);
  assert.deepEqual(errors, []);
});

test("中継しているセッションだけを、Airでのidで開く", { timeout: 15_000 }, async (t) => {
  const { path, source, save, events, errors, until, open } = setup(t, '{"items":[]}');
  save(item("a", "s1", "READY"), item("b", "s2", "READY"));
  open("s1");
  await until(() => events.length === 1);
  await source.open("s2");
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
