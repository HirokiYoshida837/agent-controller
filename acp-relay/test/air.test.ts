import type { InfoEvent, StatusEvent } from "agent-controller-core";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AirCollector } from "../src/collectors/air.ts";

const fake = join(import.meta.dirname, "fake-air-ide.ts");
const item = (resource: string, agentSessionId: string | undefined, activity: string, group?: string) => ({
  resource, title: "題名", status: 1, modifiedAt: "2026-12-28T00:00:00.000Z",
  _meta: { "x-air-ij": { agentSessionId, activity, projectDirectory: "C:/app", group: group && { id: "g", name: group, assignedAt: 0 } } },
});

function setup(t: TestContext, first: string) {
  const dir = mkdtempSync(join(tmpdir(), "air-collector-"));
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
  const collector = new AirCollector("claude", exporters, (e) => errors.push(e.message), { command: process.execPath, args: [fake, path] });
  t.after(async () => {
    await collector.close();
    rmSync(dir, { recursive: true, maxRetries: 5 });
  });
  const until = async (done: () => boolean) => {
    while (!done()) await new Promise((r) => setTimeout(r, 10));
  };
  const open = (sessionId: string) => collector.accept({ at: "", from: "agent", message: { id: 1, result: { sessionId } } });
  return { collector, save, events, states, errors, until, open };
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
    { agent: "claude", sessionId: "s1", airId: "a", unread: true, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", airId: "a", unread: false, title: "題名", group: null },
    { agent: "claude", sessionId: "s1", airId: "a", unread: false, title: "題名", group },
  ]);
  assert.deepEqual(errors, []);
});

test("中継していないセッションの状態を出し、なくなったら終わらせる", { timeout: 15_000 }, async (t) => {
  const { collector, save, events, states, until, open } = setup(t, '{"items":[]}');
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
  collector.accept({ at: "", from: "client", message: { id: 2, method: "session/close", params: { sessionId: "relayed" } } });
  await until(() => states.length === 1);
  assert.deepEqual(states.splice(0), ["relayed idle"]);
  await collector.close();
  assert.deepEqual(states.sort(), ["a ended", "relayed ended"]);
});

test("IDEに断られたら、1度だけ知らせてやめる", { timeout: 15_000 }, async (t) => {
  const { errors, events, until, open } = setup(t, "refuse");
  await until(() => errors.length > 0);
  open("s1");
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual([errors, events], [["air-ideがIDEに断られました"], []]);
});
