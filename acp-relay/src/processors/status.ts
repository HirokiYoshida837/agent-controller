import type { SessionState, StatusEvent } from "agent-controller-core";
import type { AcpRecord, Processor } from "../pipeline/interfaces.ts";

type Session = {
  cwd: string | null;
  /** 終わっていない指示の数。ACP v2では、作業中なら1 */
  turns: number;
  /** ACP v2の requires_action */
  blocked: boolean;
  /** 動いているサブエージェントのsessionId */
  children: Set<string>;
  /** 作業していないときの状態 */
  resting: SessionState;
  /** 以前のセッションを開き直したもの */
  reopened: boolean;
  /** 最後に出した状態。まだ何も出していなければ null */
  reported: SessionState | null;
};

const OPENING = new Set(["session/new", "session/load", "session/resume", "session/fork"]);
const REOPENING = new Set(["session/load", "session/resume"]);
const CLOSING = new Set(["session/close", "session/delete"]);
const ASKING = new Set(["session/request_permission", "elicitation/create"]);

/** 作業が終わった理由から、終わった後の状態を決める */
function afterStop(stopReason: unknown): SessionState {
  if (stopReason === "cancelled") return "idle";
  return stopReason === "end_turn" || stopReason == null ? "done" : "error";
}

/**
 * メッセージからセッションの状態を求め、変わったときだけ出す。
 *
 * - 新しいセッションは、最初の指示が送られるまで出さない。タブを開いただけでも作られるため
 * - 開き直したセッションは、指示がなくても idle を出す。前のacp-relayが強制終了されて
 *   running などのまま残った状態を、受け取る側で上書きできるようにするため
 * - サブエージェントは独立したセッションとして扱わず、親の状態に含める
 */
export class StatusProcessor implements Processor<StatusEvent> {
  #agent: string;
  #protocolVersion = 1;
  #sessions = new Map<string, Session>();
  /** 応答を待っている、クライアントからの要求 */
  #requests = new Map<unknown, { method: string; params: any }>();
  /** 回答を待っている、エージェントからの確認: 要求のid -> sessionId */
  #asks = new Map<unknown, string>();
  /** サブエージェントのsessionId -> 元のセッションのsessionId */
  #roots = new Map<string, string>();

  constructor(agent: string) {
    this.#agent = agent;
  }

  process({ at, from, message }: AcpRecord): StatusEvent[] {
    if (typeof message !== "object" || message === null) return [];
    const closed = from === "client" ? this.#fromClient(message) : this.#fromAgent(message);
    return [...(closed ? this.#end(closed, at) : []), ...this.#changes(at)];
  }

  finish(): StatusEvent[] {
    const at = new Date().toISOString();
    return [...this.#sessions.keys()].flatMap((id) => this.#end(id, at));
  }

  #fromClient(m: any): undefined {
    if (typeof m.method !== "string") {
      this.#asks.delete(m.id);
      return;
    }
    if (m.id !== undefined) this.#requests.set(m.id, { method: m.method, params: m.params });
    // v1では応答が作業の終わりを表す。v2では作業の始まりも終わりも state_update で届く
    if (m.method === "session/prompt" && this.#protocolVersion === 1 && typeof m.params?.sessionId === "string")
      this.#session(m.params.sessionId).turns++;
  }

  /** 閉じられたセッションがあれば、そのidを返す */
  #fromAgent(m: any): string | undefined {
    if (typeof m.method !== "string") return this.#response(m);
    const sessionId = m.params?.sessionId;
    if (m.method === "session/update") this.#update(sessionId, m.params?.update);
    else if (m.method === "$/cancel_request") this.#asks.delete(m.params?.requestId);
    else if (ASKING.has(m.method) && m.id !== undefined && typeof sessionId === "string") {
      const root = this.#rootOf(sessionId);
      this.#session(root);
      this.#asks.set(m.id, root);
    }
  }

  #response(m: any): string | undefined {
    const request = this.#requests.get(m.id);
    if (!request) return;
    this.#requests.delete(m.id);
    const { method, params } = request;

    if (method === "session/prompt") {
      const session = this.#sessions.get(params?.sessionId);
      if (this.#protocolVersion !== 1 || !session) return;
      session.turns = Math.max(0, session.turns - 1);
      session.resting = m.error ? "error" : afterStop(m.result?.stopReason);
      return;
    }
    if (m.error) return;
    if (method === "initialize") this.#protocolVersion = m.result?.protocolVersion ?? 1;
    else if (OPENING.has(method)) {
      const id = m.result?.sessionId ?? params?.sessionId;
      if (typeof id !== "string") return;
      const session = this.#session(id);
      if (typeof params?.cwd === "string") session.cwd = params.cwd;
      if (REOPENING.has(method)) session.reopened = true;
      session.children.clear(); // 履歴の再生で届いたもの。今動いているとは限らない
    } else if (CLOSING.has(method)) return params?.sessionId;
  }

  #update(sessionId: unknown, update: any): void {
    if (typeof sessionId !== "string") return;
    switch (update?.sessionUpdate) {
      case "state_update": // v2
        if (this.#roots.has(sessionId)) this.#setChild(sessionId, update.state);
        else this.#setState(this.#session(sessionId), update);
        break;
      case "subagent_update": // 標準の形
        if (typeof update.sessionId !== "string") break;
        this.#roots.set(update.sessionId, this.#rootOf(sessionId));
        if ("state" in update) this.#setChild(update.sessionId, update.state?.state);
        break;
      case "subagent_spawned": // JetBrains Air向けの形
        if (typeof update.subagentSessionId !== "string") break;
        this.#roots.set(update.subagentSessionId, this.#rootOf(sessionId));
        this.#setChild(update.subagentSessionId, "running");
        break;
      case "subagent_state_update": // 同上。終わったときだけ届く
        if (this.#roots.has(update.subagentSessionId)) this.#setChild(update.subagentSessionId, "idle");
        break;
    }
  }

  #setState(session: Session, { state, stopReason }: any): void {
    const wasWorking = session.turns > 0;
    session.blocked = state === "requires_action";
    session.turns = state === "running" || session.blocked ? 1 : 0;
    if (state === "unknown") session.resting = "unknown";
    // 作業していないときに届く idle は、今の状態の再送。完了として扱わない
    else if (state === "idle" && wasWorking) session.resting = afterStop(stopReason);
  }

  #setChild(childId: string, state: unknown): void {
    const { children } = this.#session(this.#rootOf(childId));
    if (state === "running" || state === "requires_action") children.add(childId);
    else children.delete(childId);
  }

  #changes(at: string): StatusEvent[] {
    const asking = new Set(this.#asks.values());
    const events: StatusEvent[] = [];
    for (const [sessionId, session] of this.#sessions) {
      const state = this.#stateOf(session, asking.has(sessionId));
      const unused = session.reported === null && !session.reopened && state === "idle";
      if (unused || state === session.reported) continue;
      session.reported = state;
      events.push({ agent: this.#agent, sessionId, cwd: session.cwd, state, at });
    }
    return events;
  }

  #stateOf(session: Session, asking: boolean): SessionState {
    if (asking || session.blocked) return "needs_input";
    if (session.turns > 0 || session.children.size > 0) return "running";
    return session.resting;
  }

  #end(sessionId: string, at: string): StatusEvent[] {
    const session = this.#sessions.get(sessionId);
    this.#sessions.delete(sessionId);
    for (const [id, owner] of this.#asks) if (owner === sessionId) this.#asks.delete(id);
    if (!session || session.reported === null) return [];
    return [{ agent: this.#agent, sessionId, cwd: session.cwd, state: "ended", at }];
  }

  #session(id: string): Session {
    let session = this.#sessions.get(id);
    if (!session) {
      session = { cwd: null, turns: 0, blocked: false, children: new Set(), resting: "idle", reopened: false, reported: null };
      this.#sessions.set(id, session);
    }
    return session;
  }

  #rootOf(id: string): string {
    return this.#roots.get(id) ?? id;
  }
}
