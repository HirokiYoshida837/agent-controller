import assert from "node:assert/strict";
import { test } from "node:test";
import { StatusProcessor } from "../src/processors/status.ts";

/** セッション s を1つ開いた状態から始める。それぞれの関数は、出た状態を返す */
function open(protocolVersion = 1) {
  const processor = new StatusProcessor("claude");
  const pass = (from: "client" | "agent", message: unknown) => processor.process({ at: "t", from, message });
  const client = (m: object) => pass("client", m).map((e) => e.state);
  const agent = (m: object) => pass("agent", m).map((e) => e.state);
  const update = (update: object, sessionId = "s") => agent({ method: "session/update", params: { sessionId, update } });
  client({ id: 0, method: "initialize", params: {} });
  agent({ id: 0, result: { protocolVersion } });
  client({ id: 1, method: "session/new", params: { cwd: "/work" } });
  assert.deepEqual(agent({ id: 1, result: { sessionId: "s" } }), []);
  return { processor, pass, client, agent, update };
}
const prompt = (id: number) => ({ id, method: "session/prompt", params: { sessionId: "s" } });
const ask = (id: number, sessionId = "s") => ({ id, method: "session/request_permission", params: { sessionId } });

test("指示、確認、回答、完了の順に状態が変わる。両方向で同じidが使われても混同しない", () => {
  const { client, agent, pass } = open();
  assert.deepEqual(pass("client", prompt(2)), [
    { agent: "claude", sessionId: "s", cwd: "/work", state: "running", at: "t" },
  ]);
  assert.deepEqual(agent(ask(2)), ["needs_input"]);
  assert.deepEqual(client({ id: 2, result: { outcome: { outcome: "selected" } } }), ["running"]);
  assert.deepEqual(agent({ id: 2, result: { stopReason: "end_turn" } }), ["done"]);
  assert.deepEqual(client(prompt(3)), ["running"]);
});

test("終わった理由で状態が決まる", () => {
  for (const [response, state] of [
    [{ result: { stopReason: "cancelled" } }, "idle"],
    [{ result: { stopReason: "max_tokens" } }, "error"],
    [{ error: { code: -32000 } }, "error"],
  ] as const) {
    const { client, agent } = open();
    client(prompt(2));
    assert.deepEqual(agent({ id: 2, ...response }), [state]);
  }
});

test("指示や確認が重なったら、すべて終わるまで状態を保つ", () => {
  const { client, agent } = open();
  client(prompt(2));
  assert.deepEqual(client(prompt(3)), []);
  assert.deepEqual(agent(ask(10)), ["needs_input"]);
  assert.deepEqual(agent(ask(11)), []);
  assert.deepEqual(client({ id: 10, result: {} }), []);
  assert.deepEqual(agent({ method: "$/cancel_request", params: { requestId: 11 } }), ["running"]);
  assert.deepEqual(agent({ id: 2, result: { stopReason: "end_turn" } }), []);
  assert.deepEqual(agent({ id: 3, result: { stopReason: "end_turn" } }), ["done"]);
});

test("サブエージェントは親の状態に含める(標準の形とAir向けの形)", () => {
  const standard = (state: string) => ({ sessionUpdate: "subagent_update", sessionId: "c", state: { state } });
  const air = (sessionUpdate: string) => ({ sessionUpdate, subagentSessionId: "c" });
  for (const [started, ended] of [
    [standard("running"), standard("idle")],
    [air("subagent_spawned"), air("subagent_state_update")],
  ] as const) {
    const { client, agent, update } = open();
    client(prompt(2));
    update(started);
    assert.deepEqual(agent({ id: 2, result: { stopReason: "end_turn" } }), []);
    assert.deepEqual(agent(ask(10, "c")), ["needs_input"]);
    assert.deepEqual(client({ id: 10, result: {} }), ["running"]);
    assert.deepEqual(update(ended), ["done"]);
  }
});

test("ACP v2では state_update で決まり、再送された idle は完了にしない", () => {
  const { client, agent, update } = open(2);
  const state = (state: string, stopReason?: string) => update({ sessionUpdate: "state_update", state, stopReason });
  assert.deepEqual(state("idle", "end_turn"), []);
  assert.deepEqual(client(prompt(2)), []);
  assert.deepEqual(state("running"), ["running"]);
  assert.deepEqual(agent({ id: 2, result: { messageId: "m" } }), []);
  assert.deepEqual(state("requires_action"), ["needs_input"]);
  assert.deepEqual(state("idle", "cancelled"), ["idle"]);
  assert.deepEqual(state("idle", "end_turn"), []);
});

test("開き直したセッションは、指示がなくても idle を出す", () => {
  for (const method of ["session/load", "session/resume"]) {
    const { client, agent, pass } = open();
    client({ id: 5, method, params: { sessionId: "old", cwd: "/old" } });
    assert.deepEqual(pass("agent", { id: 5, result: {} }), [
      { agent: "claude", sessionId: "old", cwd: "/old", state: "idle", at: "t" },
    ]);
    client({ id: 6, method, params: { sessionId: "gone", cwd: "/old" } });
    assert.deepEqual(agent({ id: 6, error: { code: -32002 } }), []);
  }
});

test("閉じたときと中継が終わったときに ended を出す。使われていないセッションは出さない", () => {
  const { processor, client, agent } = open();
  assert.deepEqual(processor.finish(), []);

  client(prompt(2));
  client({ id: 3, method: "session/close", params: { sessionId: "s" } });
  assert.deepEqual(agent({ id: 3, result: {} }), ["ended"]);
  assert.deepEqual(agent({ id: 2, result: { stopReason: "cancelled" } }), []);

  client({ id: 4, method: "session/prompt", params: { sessionId: "other" } });
  assert.deepEqual(processor.finish().map((e) => [e.sessionId, e.state]), [["other", "ended"]]);
});
