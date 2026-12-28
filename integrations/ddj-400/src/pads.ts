import type { InfoEvent, OpenRequest, SessionState, StatusEvent, StatusSnapshot } from "agent-controller-core";

const keyOf = (e: { agent: string; sessionId: string }) => JSON.stringify([e.agent, e.sessionId]);

/**
 * どのセッションをどのパッドに出すかを決める。
 * 届いた順に空いている一番若いパッドに入れ、終わるまで動かさない。
 * パッドが足りない分は、空くまで待たせる。
 */
export class Pads {
  #sessions = new Map<string, SessionState>();
  /** 読み終えたと分かっているセッション */
  #read = new Set<string>();
  #slots: (string | null)[];

  constructor(count: number) {
    this.#slots = Array(count).fill(null);
  }

  /** 一覧で作り直す。前からあるセッションの位置は変えない */
  reset(sessions: StatusSnapshot["sessions"]): void {
    const latest = new Map(sessions.map((e) => [keyOf(e), e.state]));
    this.#read = new Set(sessions.filter((e) => e.info?.unread === false).map(keyOf));
    for (const key of this.#sessions.keys()) if (!latest.has(key)) this.#sessions.delete(key);
    for (const [key, state] of latest) this.#sessions.set(key, state);
    this.#assign();
  }

  update(event: StatusEvent): void {
    if (event.state === "ended") {
      this.#sessions.delete(keyOf(event));
      this.#read.delete(keyOf(event));
    } else this.#sessions.set(keyOf(event), event.state);
    this.#assign();
  }

  updateInfo(event: InfoEvent): void {
    if (event.unread) this.#read.delete(keyOf(event));
    else this.#read.add(keyOf(event));
  }

  /** パッドごとに見せる状態。空きは null。読み終えた done は、もう知らせなくてよいので idle として見せる */
  states(): (SessionState | null)[] {
    return this.#slots.map((key) => {
      if (key === null) return null;
      const state = this.#sessions.get(key)!;
      return state === "done" && this.#read.has(key) ? "idle" : state;
    });
  }

  /** そのパッドに出しているセッション。空きは null */
  sessionAt(pad: number): OpenRequest | null {
    const key = this.#slots[pad] ?? null;
    if (key === null) return null;
    const [agent, sessionId] = JSON.parse(key);
    return { agent, sessionId };
  }

  #assign(): void {
    this.#slots = this.#slots.map((key) => (key !== null && this.#sessions.has(key) ? key : null));
    for (const key of this.#sessions.keys()) {
      if (this.#slots.includes(key)) continue;
      const free = this.#slots.indexOf(null);
      if (free < 0) return;
      this.#slots[free] = key;
    }
  }
}
