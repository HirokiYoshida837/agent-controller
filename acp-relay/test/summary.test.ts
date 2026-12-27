import assert from "node:assert/strict";
import { test } from "node:test";
import type { Side } from "../src/pipeline/interfaces.ts";
import { SummaryProcessor, type SummaryLevel } from "../src/processors/summary.ts";

function record(level: SummaryLevel) {
  const processor = new SummaryProcessor(level);
  return (from: Side, message: object) =>
    processor.process({ at: "t", from, message }).map((s) => `${s.type} ${s.method}${s.update ? ` ${s.update}` : ""}`);
}
const update = (sessionUpdate: string) => ({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate } } });

test("mainでは、定期的な問い合わせとその応答、細かい更新を省く", () => {
  const pass = record("main");
  assert.deepEqual(pass("client", { id: 1, method: "session/list" }), []);
  assert.deepEqual(pass("client", { id: 2, method: "session/prompt" }), ["request session/prompt"]);
  assert.deepEqual(pass("agent", { id: 1, result: {} }), []);
  assert.deepEqual(pass("agent", { method: "_session/list/changes" }), []);
  assert.deepEqual(pass("agent", update("agent_message_chunk")), []);
  assert.deepEqual(pass("agent", update("tool_call")), ["notification session/update tool_call"]);
  assert.deepEqual(pass("agent", update("something_new")), ["notification session/update something_new"]);
  assert.deepEqual(pass("agent", { id: 2, result: {} }), ["response session/prompt"]);
});

test("省く種類の要求でも、失敗した応答は残す", () => {
  const pass = record("main");
  pass("client", { id: 1, method: "session/list" });
  assert.deepEqual(pass("agent", { id: 1, error: { code: -32603 } }), ["response session/list"]);
});

test("両方向で同じidが使われても、応答を元の要求と結びつける", () => {
  const pass = record("main");
  pass("client", { id: 1, method: "session/list" });
  pass("agent", { id: 1, method: "session/request_permission" });
  assert.deepEqual(pass("client", { id: 1, result: {} }), ["response session/request_permission"]);
  assert.deepEqual(pass("agent", { id: 1, result: {} }), []);
});

test("allでは省かない", () => {
  const pass = record("all");
  assert.equal(pass("client", { id: 1, method: "session/list" }).length, 1);
  assert.equal(pass("agent", update("agent_message_chunk")).length, 1);
});
