import type { InfoEvent, SessionInfo, StatusEvent, StatusSnapshot } from "agent-controller-core";

const keyOf = (e: { agent: string; sessionId: string }) => JSON.stringify([e.agent, e.sessionId]);

/** セッションごとに、最後に届いた状態と情報を持つ。終わったセッションは残さない */
export class StatusStore {
  #sessions = new Map<string, StatusEvent>();
  /** 状態とは別に届くので、分けて持つ */
  #info = new Map<string, SessionInfo>();

  put(event: StatusEvent): void {
    const key = keyOf(event);
    if (event.state === "ended") {
      this.#sessions.delete(key);
      this.#info.delete(key);
    } else this.#sessions.set(key, event);
  }

  putInfo(event: InfoEvent): void {
    const { unread, title, group } = event;
    this.#info.set(keyOf(event), { unread, title, group });
  }

  snapshot(): StatusSnapshot {
    const sessions = [...this.#sessions].map(([key, event]) => {
      const info = this.#info.get(key);
      return info ? { ...event, info } : event;
    });
    return { sessions };
  }
}
