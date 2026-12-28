import type { StatusEvent, StatusSnapshot } from "agent-controller-core";

/** セッションごとに、最後に届いた状態を持つ。終わったセッションは残さない */
export class StatusStore {
  #sessions = new Map<string, StatusEvent>();

  put(event: StatusEvent): void {
    const key = JSON.stringify([event.agent, event.sessionId]);
    if (event.state === "ended") this.#sessions.delete(key);
    else this.#sessions.set(key, event);
  }

  snapshot(): StatusSnapshot {
    return { sessions: [...this.#sessions.values()] };
  }
}
