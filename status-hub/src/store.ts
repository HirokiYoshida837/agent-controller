import type { InfoEvent, StatusEvent, StatusSnapshot } from "agent-controller-core";

type Event = { agent: string; sessionId: string; at: string };
const keyOf = (e: { agent: string; sessionId: string }) => JSON.stringify([e.agent, e.sessionId]);

/** acp-relayは同じものを定期的に送り直す。前と同じか、前より古ければ false */
const isNews = (event: Event, last: Event | undefined) =>
  !last || (Date.parse(event.at) >= Date.parse(last.at) && JSON.stringify(event) !== JSON.stringify(last));

/** セッションごとに、最後に届いた状態と情報を持つ。終わったセッションは残さない */
export class StatusStore {
  #sessions = new Map<string, StatusEvent>();
  /** 状態とは別に届くので、分けて持つ */
  #info = new Map<string, InfoEvent>();

  /** 新しい内容だったかどうかを返す */
  put(event: StatusEvent): boolean {
    const key = keyOf(event);
    if (!isNews(event, this.#sessions.get(key))) return false;
    if (event.state === "ended") {
      this.#sessions.delete(key);
      this.#info.delete(key);
    } else this.#sessions.set(key, event);
    return true;
  }

  /** 新しい内容だったかどうかを返す */
  putInfo(event: InfoEvent): boolean {
    const key = keyOf(event);
    if (!isNews(event, this.#info.get(key))) return false;
    this.#info.set(key, event);
    return true;
  }

  /** Airの中でのid。Airの情報が届いていなければ undefined */
  airId(session: { agent: string; sessionId: string }): string | undefined {
    return this.#info.get(keyOf(session))?.airId;
  }

  hasGroup(id: string): boolean {
    return [...this.#info.values()].some((info) => info.group?.id === id);
  }

  snapshot(): StatusSnapshot {
    const sessions = [...this.#sessions].map(([key, event]) => {
      const info = this.#info.get(key);
      if (!info) return event;
      const { airId, unread, title, group } = info;
      return { ...event, info: { airId, unread, title, group } };
    });
    return { sessions };
  }
}
