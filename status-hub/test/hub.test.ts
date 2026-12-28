import type { StatusSnapshot } from "agent-controller-core";
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createHub } from "../src/server.ts";
import { StatusStream } from "../src/stream.ts";

async function start(t: TestContext) {
  const seen: string[] = [];
  const server = createHub((e) => seen.push(e.state));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/status`;
  const post = async (body: unknown, headers = {}) =>
    (await fetch(url, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) })).status;
  const list = async () => ((await (await fetch(url)).json()) as StatusSnapshot).sessions;
  return { url, seen, post, list };
}
const event = (sessionId: string, state: string) => ({
  agent: "claude", sessionId, cwd: null, state, at: "2026-12-28T00:00:00.000Z",
});

test("セッションごとに最後の状態を返し、終わったものは消す", async (t) => {
  const { seen, post, list } = await start(t);
  for (const e of [event("a", "running"), event("b", "running"), event("a", "done")]) assert.equal(await post(e), 200);
  assert.deepEqual((await list()).map((s) => [s.sessionId, s.state]), [["a", "done"], ["b", "running"]]);
  await post(event("a", "ended"));
  assert.deepEqual((await list()).map((s) => s.sessionId), ["b"]);
  assert.deepEqual(seen, ["running", "running", "done", "ended"]);
});

test("形の合わないものは受け取らず、知らない項目は捨てる", async (t) => {
  const { seen, post, list } = await start(t);
  for (const bad of ["", "null", "{", event("a", "sleeping"), event("a", "toString"), { ...event("a", "done"), at: "x" }, event("", "done")])
    assert.equal(await post(bad), 400);
  assert.deepEqual(seen, []);
  await post({ ...event("a", "done"), secret: "x" });
  assert.deepEqual(await list(), [event("a", "done")]);
});

test("Webページからの読み書きと、大きすぎるデータを断る", async (t) => {
  const { url, post } = await start(t);
  const headers = { origin: "https://example.com" };
  assert.equal(await post(event("a", "done"), headers), 403);
  assert.equal((await fetch(`${url}/stream`, { headers })).status, 403);
  assert.equal(await post("x".repeat(70_000)), 413);
  assert.equal((await fetch(url + "x")).status, 404);
  assert.equal((await fetch(url, { method: "DELETE" })).status, 404);
});

/** SSEにつなぎ、イベントを1つずつ読む */
async function subscribe(url: string) {
  const abort = new AbortController();
  const response = await fetch(`${url}/stream`, { signal: abort.signal });
  assert.match(response.headers.get("content-type")!, /^text\/event-stream/);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  const next = async () => {
    while (!buffer.includes("\n\n")) {
      const { done, value } = await reader.read();
      if (done) return null;
      buffer += value;
    }
    const end = buffer.indexOf("\n\n");
    const [, name, data] = /^event: (.*)\ndata: (.*)$/.exec(buffer.slice(0, end))!;
    buffer = buffer.slice(end + 2);
    return [name, JSON.parse(data!)];
  };
  return { next, leave: () => abort.abort() };
}

test("つないだ全員に、今の一覧と、その後の変化を順番どおり流す", async (t) => {
  const { url, post } = await start(t);
  await post(event("a", "running"));
  const first = await subscribe(url);
  const second = await subscribe(url);
  await post(event("a", "done"));
  const late = await subscribe(url);
  await post(event("a", "ended"));

  for (const s of [first, second]) {
    assert.deepEqual(await s.next(), ["snapshot", { sessions: [event("a", "running")] }]);
    assert.deepEqual(await s.next(), ["status", event("a", "done")]);
    assert.deepEqual(await s.next(), ["status", event("a", "ended")]);
  }
  assert.deepEqual(await late.next(), ["snapshot", { sessions: [event("a", "done")] }]);
  assert.deepEqual(await late.next(), ["status", event("a", "ended")]);

  first.leave();
  await post(event("b", "running"));
  assert.deepEqual(await second.next(), ["status", event("b", "running")]);
});

test("サーバーを閉じると、つながっている相手の受信も終わる", async () => {
  const server = createHub(() => {});
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const s = await subscribe(`http://127.0.0.1:${(server.address() as AddressInfo).port}/status`);
  await s.next();
  server.close();
  assert.equal(await s.next(), null);
});

test("定期的にpingを流し、受け取りが遅すぎる相手だけを切断する", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const stream = new StatusStream();
  const connect = (writableLength: number) => {
    const res = { writableLength, sent: [] as string[], destroyed: false,
      on() {}, writeHead() {}, end() {}, write(s: string) { res.sent.push(s); }, destroy() { res.destroyed = true; } };
    stream.subscribe(res as unknown as ServerResponse, { sessions: [] });
    return res;
  };
  const fast = connect(0);
  const slow = connect(2 * 1024 * 1024);
  t.mock.timers.tick(15_000);
  assert.deepEqual([fast.sent.length, fast.sent[1], fast.destroyed], [2, ": ping\n\n", false]);
  assert.deepEqual([slow.sent.length, slow.destroyed], [1, true]);
  stream.close();
});

test("情報を状態とは別に受け取り、一覧に付けて流す", async (t) => {
  const { url, post, list } = await start(t);
  const postInfo = async (body: unknown) =>
    (await fetch(new URL("info", url), { method: "POST", body: JSON.stringify(body) })).status;
  const group = { id: "g", name: "G", assignedAt: "2026-12-28T00:00:00.000Z" };
  const info = { airId: "local:1", unread: true, title: "題名", group };
  const infoEvent = { agent: "claude", sessionId: "a", ...info, at: "2026-12-28T00:00:00.000Z" };
  await post(event("a", "done"));
  const s = await subscribe(url);
  await s.next();
  for (const bad of [{ airId: undefined }, { airId: 'a"b' }, { unread: "yes" }, { title: 1 }, { group: undefined }, { group: "G" }, { group: { ...group, assignedAt: "x" } }])
    assert.equal(await postInfo({ ...infoEvent, ...bad }), 400);
  assert.equal(await postInfo({ ...infoEvent, secret: "x" }), 200);
  assert.deepEqual(await s.next(), ["info", infoEvent]);
  assert.deepEqual(await list(), [{ ...event("a", "done"), info }]);

  // 状態が変わっても情報は残り、終わったら一緒に消える
  await post(event("a", "running"));
  assert.deepEqual(await list(), [{ ...event("a", "running"), info }]);
  await post(event("a", "ended"));
  await post(event("a", "idle"));
  assert.deepEqual(await list(), [event("a", "idle")]);
  s.leave();
});

test("送り直された同じものや、前より古いものは流さない", async (t) => {
  const { url, seen, post, list } = await start(t);
  const at = (second: number) => `2026-12-28T00:00:0${second}.000Z`;
  const s = await subscribe(url);
  await s.next();
  const done = { ...event("a", "done"), at: at(2) };
  const info = { agent: "claude", sessionId: "a", airId: "local:1", unread: true, title: null, group: null, at: at(2) };
  const postInfo = (body: object) => fetch(new URL("info", url), { method: "POST", body: JSON.stringify(body) });
  for (const e of [done, done, { ...event("a", "running"), at: at(1) }]) assert.equal(await post(e), 200);
  for (const e of [info, info, { ...info, unread: false, at: at(1) }]) await postInfo(e);
  await post({ ...event("a", "running"), at: at(3) });
  assert.deepEqual(seen, ["done", "running"]);
  assert.deepEqual([(await s.next())![0], (await s.next())![0], (await s.next())![1].state], ["status", "info", "running"]);
  assert.equal((await list())[0]!.info!.unread, true);
  s.leave();
});

test("開く頼みを、Airでのidにして全員に流す。Airにないセッションは断る", async (t) => {
  const { url, post } = await start(t);
  const send = async (path: string, body: object) =>
    (await fetch(new URL(path, url), { method: "POST", body: JSON.stringify(body) })).status;
  const open = (body: object) => send("open", body);
  await post(event("a", "done"));
  await post(event("b", "done"));
  const { at } = event("a", "done");
  await send("info", { agent: "claude", sessionId: "a", airId: "local:1", unread: false, title: null, group: null, at });
  const s = await subscribe(url);
  await s.next();
  assert.equal(await open({ agent: "claude" }), 400);
  assert.equal(await open({ agent: "claude", sessionId: "b" }), 404);
  assert.equal(await open({ agent: "claude", sessionId: "a", secret: "x" }), 200);
  assert.deepEqual(await s.next(), ["open", { airId: "local:1" }]);
  s.leave();
});

test("グループを選ぶ頼みを、つないだ全員に流す。知らないグループは断る", async (t) => {
  const { url, post } = await start(t);
  const send = async (path: string, body: object) =>
    (await fetch(new URL(path, url), { method: "POST", body: JSON.stringify(body) })).status;
  await post(event("a", "done"));
  const group = { id: "G1", name: "G", assignedAt: "2026-12-28T00:00:00.000Z" };
  await send("info", { agent: "claude", sessionId: "a", airId: "local:1", unread: false, title: null, group, at: group.assignedAt });
  const s = await subscribe(url);
  await s.next();
  assert.equal(await send("select-group", {}), 400);
  assert.equal(await send("select-group", { groupId: 'G"1' }), 400);
  assert.equal(await send("select-group", { groupId: "G2" }), 404);
  assert.equal(await send("select-group", { groupId: "G1", secret: "x" }), 200);
  assert.deepEqual(await s.next(), ["select-group", { groupId: "G1" }]);
  s.leave();
});
