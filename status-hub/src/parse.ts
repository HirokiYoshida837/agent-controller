import type { SessionState, StatusEvent } from "agent-controller-core";

// SessionState に種類が増えたとき、ここに足し忘れると型チェックで分かる
const STATES: Record<SessionState, true> = {
  idle: true, running: true, needs_input: true, done: true, error: true, unknown: true, ended: true,
};

/** 届いたJSONを検査し、決まった項目だけを取り出す */
export function parseStatusEvent(text: string): StatusEvent {
  const { agent, sessionId, cwd, state, at } = Object(JSON.parse(text));
  if (typeof agent !== "string" || !agent) throw new Error("agent がありません");
  if (typeof sessionId !== "string" || !sessionId) throw new Error("sessionId がありません");
  if (cwd !== null && typeof cwd !== "string") throw new Error("cwd は文字列か null にしてください");
  if (typeof state !== "string" || !Object.hasOwn(STATES, state)) throw new Error("state が不明な値です");
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) throw new Error("at が時刻ではありません");
  return { agent, sessionId, cwd, state: state as SessionState, at };
}
