import type { InfoEvent, SessionState, StatusEvent } from "agent-controller-core";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createHub } from "../../../../status-hub/src/server.ts";
import { requestOpen, requestSelectGroup, subscribe } from "../src/hub.ts";
import { isLit } from "../src/lights.ts";
import { Pads } from "../src/pads.ts";

const event = (sessionId: string, state: SessionState): StatusEvent => ({
  agent: "claude", sessionId, cwd: null, state, at: "2026-12-28T00:00:00.000Z",
});

const info = (sessionId: string, group: string | null, order = 0, unread = false): InfoEvent => ({
  agent: "claude", sessionId, airId: sessionId, unread, title: null, at: "2026-12-28T00:00:00.000Z",
  group: group === null ? null : { id: group, name: `名前${group}`, assignedAt: new Date(order).toISOString() },
});
/** セッションを足す。order はグループに入れた順 */
const add = (pads: Pads, id: string, state: SessionState, group: string | null, order = 0, unread = false) => {
  pads.update(event(id, state));
  pads.updateInfo(info(id, group, order, unread));
};
const opens = (pads: Pads) => [4, 5, 6, 7].map((pad) => {
  const result = pads.press(pad);
  return result && "open" in result ? result.open.sessionId : null;
});

test("グループは作った順、セッションは入れた順に並べ、グループなしは最後にする", () => {
  const pads = new Pads();
  assert.deepEqual(pads.states(), Array(8).fill(null));
  pads.update(event("x", "running")); // 情報がまだ届いていない
  add(pads, "b2", "running", "B", 2);
  add(pads, "a1", "running", "A", 1);
  add(pads, "b1", "idle", "B", 1);
  assert.deepEqual(pads.states(), ["running", "idle", "idle", null, "running", null, null, null]);
  assert.deepEqual(opens(pads), ["a1", null, null, null]);
  assert.deepEqual(pads.press(1), { selected: { id: "B", name: "名前B" } });
  assert.deepEqual(pads.states(), ["idle", "running", "idle", null, "idle", "running", null, null]);
  assert.deepEqual(opens(pads), ["b1", "b2", null, null]);
  assert.deepEqual(pads.press(2), { selected: { id: null, name: "グループなし" } });
  assert.deepEqual(opens(pads), ["x", null, null, null]);
  assert.equal(pads.press(3), null);

  pads.update(event("x", "ended")); // 選んでいたグループがなくなれば、先頭に戻る
  assert.deepEqual(opens(pads), ["a1", null, null, null]);
});

test("上段は、選んでいないグループの用事も知らせる", () => {
  const pads = new Pads();
  add(pads, "a", "running", "A");
  add(pads, "b1", "done", "B", 1, true);
  add(pads, "b2", "running", "B", 2);
  const top = () => pads.states().slice(0, 2);
  assert.deepEqual(top(), ["running", "done"]);
  pads.update(event("b2", "error"));
  assert.deepEqual(top(), ["running", "error"]);
  pads.update(event("b2", "needs_input"));
  assert.deepEqual(top(), ["running", "needs_input"]);
  pads.update(event("b2", "running"));
  pads.updateInfo(info("b1", "B", 1, false)); // 読んだ
  assert.deepEqual(top(), ["running", "idle"]);
});

test("5つ以上あるグループは、もう一度押すと続きを見せる", () => {
  const pads = new Pads();
  for (let i = 0; i < 6; i++) add(pads, `s${i}`, "running", "A", i);
  assert.deepEqual(opens(pads), ["s0", "s1", "s2", "s3"]);
  pads.press(0);
  assert.deepEqual(opens(pads), ["s4", "s5", null, null]);
  pads.press(0);
  assert.deepEqual(opens(pads), ["s0", "s1", "s2", "s3"]);
  pads.press(0);
  for (const id of ["s4", "s5"]) pads.update(event(id, "ended")); // 見ていたところがなくなる
  assert.deepEqual(opens(pads), ["s0", "s1", "s2", "s3"]);
});

test("一覧で作り直しても、順番と選んだグループは変えない", () => {
  const pads = new Pads();
  add(pads, "x", "running", null);
  add(pads, "y", "running", null);
  add(pads, "a", "running", "A");
  pads.press(1);
  const { group } = info("a", "A");
  pads.reset([event("z", "running"), event("y", "done"), { ...event("a", "done"), info: { airId: "a", unread: false, title: null, group } }, event("x", "idle")]);
  // a は既読、y は未読か不明。グループなしの idle は出さない
  assert.deepEqual(opens(pads), ["y", "z", null, null]);
  assert.deepEqual(pads.states(), ["idle", "done", null, null, "done", "running", null, null]);
  pads.reset([]);
  assert.deepEqual(pads.states(), Array(8).fill(null));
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
  const hub = createHub(() => {}, () => {}, (r) => opened.push(r.sessionId), (r) => opened.push(r.groupId));
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(hub.address() as AddressInfo).port}/status`;
  const post = (e: StatusEvent) => fetch(url, { method: "POST", body: JSON.stringify(e) });
  await post(event("a", "running"));

  const messages = subscribe(`${url}/stream`);
  assert.deepEqual((await messages.next()).value, { type: "snapshot", data: { sessions: [event("a", "running")] } });
  const long = { ...event("a", "done"), cwd: "/日本語/".repeat(3000) }; // 分割されて届いても読める
  await post(long);
  assert.deepEqual((await messages.next()).value, { type: "status", data: long });
  const info = { agent: "claude", sessionId: "a", airId: "a", unread: false, title: "題名", group: null, at: long.at };
  await fetch(new URL("info", url), { method: "POST", body: JSON.stringify(info) });
  assert.deepEqual((await messages.next()).value, { type: "info", data: info });
  await requestOpen(`${url}/stream`, { agent: "claude", sessionId: "a" });
  await assert.rejects(requestSelectGroup(`${url}/stream`, { groupId: "G" })); // まだ知らないグループ
  const grouped = { ...info, group: { id: "G", name: "名前", assignedAt: long.at } };
  await fetch(new URL("info", url), { method: "POST", body: JSON.stringify(grouped) });
  assert.deepEqual((await messages.next()).value, { type: "info", data: grouped });
  await requestSelectGroup(`${url}/stream`, { groupId: "G" });
  assert.deepEqual(opened, ["a", "G"]);
  hub.close();
  assert.equal((await messages.next()).done, true);
  await assert.rejects(subscribe(`${url}/stream`).next());
});
