import type { SessionState, StatusEvent } from "agent-controller-core";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createHub } from "../../../status-hub/src/server.ts";
import { requestOpen, subscribe } from "../src/hub.ts";
import { isLit } from "../src/lights.ts";
import { Pads } from "../src/pads.ts";

const event = (sessionId: string, state: SessionState): StatusEvent => ({
  agent: "claude", sessionId, cwd: null, state, at: "2026-12-28T00:00:00.000Z",
});

test("届いた順にパッドへ入れ、終わるまで位置を変えない", () => {
  const pads = new Pads(3);
  for (const id of ["a", "b", "c", "d"]) pads.update(event(id, "running"));
  pads.update(event("d", "done")); // パッドが足りず、待っている
  assert.deepEqual(pads.states(), ["running", "running", "running"]);
  pads.update(event("b", "ended"));
  assert.deepEqual(pads.states(), ["running", "done", "running"]);
  pads.update(event("a", "ended"));
  assert.deepEqual(pads.states(), [null, "done", "running"]);
});

test("一覧で作り直しても、残っているセッションの位置は変えない", () => {
  const pads = new Pads(3);
  for (const id of ["a", "b"]) pads.update(event(id, "running"));
  pads.reset([event("c", "idle"), event("b", "done")]);
  assert.deepEqual(pads.states(), ["idle", "done", null]);
  assert.deepEqual([pads.sessionAt(1), pads.sessionAt(2)], [{ agent: "claude", sessionId: "b" }, null]);
  pads.reset([]);
  assert.deepEqual(pads.states(), [null, null, null]);
});

test("読み終えた done だけを idle として見せる", () => {
  const pads = new Pads(1);
  const info = (unread: boolean) => ({ agent: "claude", sessionId: "a", unread, title: null, group: null });
  const at = "2026-12-28T00:00:00.000Z";
  pads.update(event("a", "done"));
  assert.deepEqual(pads.states(), ["done"]); // 未読か分からない
  pads.updateInfo({ ...info(true), at });
  assert.deepEqual(pads.states(), ["done"]);
  pads.updateInfo({ ...info(false), at });
  assert.deepEqual(pads.states(), ["idle"]);
  pads.update(event("a", "needs_input"));
  assert.deepEqual(pads.states(), ["needs_input"]);
  pads.reset([{ ...event("a", "done"), info: info(false) }]);
  assert.deepEqual(pads.states(), ["idle"]);
  pads.reset([event("a", "done")]);
  assert.deepEqual(pads.states(), ["done"]);
});

test("状態ごとに決まった光り方をする", () => {
  const at = (state: SessionState | null, ...times: number[]) => times.map((t) => isLit(state, t));
  assert.deepEqual(at(null, 0, 500), [false, false]);
  assert.deepEqual(at("running", 0, 12_345), [true, true]);
  assert.deepEqual(at("needs_input", 0, 149, 150, 299, 300), [true, true, false, false, true]);
  assert.deepEqual(at("done", 999, 1000, 2000), [true, false, true]);
  assert.deepEqual(at("error", 0, 100, 200, 300, 999), [true, false, true, false, false]);
  assert.deepEqual(at("idle", 99, 100, 2999, 3000), [true, false, false, true]);
});

test("status-hubの一覧と変化を順に受け取り、hubが止まると終わる", async () => {
  const opened: string[] = [];
  const hub = createHub(() => {}, () => {}, (r) => opened.push(r.sessionId));
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(hub.address() as AddressInfo).port}/status`;
  const post = (e: StatusEvent) => fetch(url, { method: "POST", body: JSON.stringify(e) });
  await post(event("a", "running"));

  const messages = subscribe(`${url}/stream`);
  assert.deepEqual((await messages.next()).value, { type: "snapshot", data: { sessions: [event("a", "running")] } });
  const long = { ...event("a", "done"), cwd: "/日本語/".repeat(3000) }; // 分割されて届いても読める
  await post(long);
  assert.deepEqual((await messages.next()).value, { type: "status", data: long });
  const info = { agent: "claude", sessionId: "a", unread: false, title: "題名", group: null, at: long.at };
  await fetch(new URL("info", url), { method: "POST", body: JSON.stringify(info) });
  assert.deepEqual((await messages.next()).value, { type: "info", data: info });
  await requestOpen(`${url}/stream`, { agent: "claude", sessionId: "a" });
  assert.deepEqual(opened, ["a"]);
  hub.close();
  assert.equal((await messages.next()).done, true);
  await assert.rejects(subscribe(`${url}/stream`).next());
});
