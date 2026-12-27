import type { StatusEvent } from "agent-controller-core";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createHub } from "../src/server.ts";

async function start(t: TestContext) {
  const seen: string[] = [];
  const server = createHub((e) => seen.push(e.state));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/status`;
  const post = async (body: unknown, headers = {}) =>
    (await fetch(url, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) })).status;
  const list = async () => ((await (await fetch(url)).json()) as { sessions: StatusEvent[] }).sessions;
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
  assert.equal(await post(event("a", "done"), { origin: "https://example.com" }), 403);
  assert.equal(await post("x".repeat(70_000)), 413);
  assert.equal((await fetch(url + "x")).status, 404);
  assert.equal((await fetch(url, { method: "DELETE" })).status, 405);
});
