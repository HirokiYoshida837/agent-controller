import type { SessionState, StatusEvent } from "agent-controller-core";

const keyOf = (e: StatusEvent) => JSON.stringify([e.agent, e.sessionId]);

/**
 * どのセッションをどのパッドに出すかを決める。
 * 届いた順に空いている一番若いパッドに入れ、終わるまで動かさない。
 * パッドが足りない分は、空くまで待たせる。
 */
export class Pads {
  #sessions = new Map<string, SessionState>();
  #slots: (string | null)[];

  constructor(count: number) {
    this.#slots = Array(count).fill(null);
  }

  /** 一覧で作り直す。前からあるセッションの位置は変えない */
  reset(sessions: StatusEvent[]): void {
    const latest = new Map(sessions.map((e) => [keyOf(e), e.state]));
    for (const key of this.#sessions.keys()) if (!latest.has(key)) this.#sessions.delete(key);
    for (const [key, state] of latest) this.#sessions.set(key, state);
    this.#assign();
  }

  update(event: StatusEvent): void {
    if (event.state === "ended") this.#sessions.delete(keyOf(event));
    else this.#sessions.set(keyOf(event), event.state);
    this.#assign();
  }

  /** パッドごとの状態。空きは null */
  states(): (SessionState | null)[] {
    return this.#slots.map((key) => (key === null ? null : this.#sessions.get(key)!));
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
