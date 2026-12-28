import type { InfoEvent, OpenRequest, SelectGroupRequest, SessionGroup, SessionState, StatusEvent } from "agent-controller-core";

// SessionState に種類が増えたとき、ここに足し忘れると型チェックで分かる
const STATES: Record<SessionState, true> = {
  idle: true, running: true, needs_input: true, done: true, error: true, unknown: true, ended: true,
};

/** 届いたJSONを検査し、決まった項目だけを取り出す */
export function parseStatusEvent(text: string): StatusEvent {
  const { cwd, state, ...rest } = Object(JSON.parse(text));
  const { agent, sessionId, at } = parseCommon(rest);
  if (cwd !== null && typeof cwd !== "string") throw new Error("cwd は文字列か null にしてください");
  if (typeof state !== "string" || !Object.hasOwn(STATES, state)) throw new Error("state が不明な値です");
  return { agent, sessionId, cwd, state: state as SessionState, at };
}

export function parseInfoEvent(text: string): InfoEvent {
  const { airId, unread, title, group, ...rest } = Object(JSON.parse(text));
  // プラグインがJSONを簡単に読めるよう、使える文字を限る
  if (typeof airId !== "string" || !/^[\w:.-]+$/.test(airId)) throw new Error("airId に使えない文字があります");
  if (typeof unread !== "boolean") throw new Error("unread は true か false にしてください");
  if (title !== null && typeof title !== "string") throw new Error("title は文字列か null にしてください");
  const { agent, sessionId, at } = parseCommon(rest);
  return { agent, sessionId, airId, unread, title, group: group === null ? null : parseGroup(group), at };
}

function parseGroup(raw: unknown): SessionGroup {
  const { id, name, assignedAt } = Object(raw);
  if (typeof id !== "string" || !id) throw new Error("group.id がありません");
  if (typeof name !== "string") throw new Error("group.name がありません");
  if (typeof assignedAt !== "string" || Number.isNaN(Date.parse(assignedAt)))
    throw new Error("group.assignedAt が時刻ではありません");
  return { id, name, assignedAt };
}

export function parseOpenRequest(text: string): OpenRequest {
  return parseSession(Object(JSON.parse(text)));
}

export function parseSelectGroupRequest(text: string): SelectGroupRequest {
  const { groupId } = Object(JSON.parse(text));
  // プラグインがJSONを簡単に読めるよう、使える文字を限る。Airのidは英数字だけでできている
  if (typeof groupId !== "string" || !/^[\w-]+$/.test(groupId)) throw new Error("groupId が英数字ではありません");
  return { groupId };
}

function parseSession({ agent, sessionId }: Record<string, unknown>) {
  if (typeof agent !== "string" || !agent) throw new Error("agent がありません");
  if (typeof sessionId !== "string" || !sessionId) throw new Error("sessionId がありません");
  return { agent, sessionId };
}

function parseCommon({ at, ...rest }: Record<string, unknown>) {
  const { agent, sessionId } = parseSession(rest);
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) throw new Error("at が時刻ではありません");
  return { agent, sessionId, at };
}
