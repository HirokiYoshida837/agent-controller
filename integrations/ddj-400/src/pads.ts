import type { InfoEvent, OpenRequest, SessionInfo, SessionState, StatusEvent, StatusSnapshot } from "agent-controller-core";

/** 上段はグループ、下段は選んだグループのセッション */
const ROW = 4;
export const PAD_COUNT = ROW * 2;

type Session = OpenRequest & { state: SessionState };
type Group = { id: string | null; name: string; sessions: Session[] };

const keyOf = (e: OpenRequest) => JSON.stringify([e.agent, e.sessionId]);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** グループの中に1つでもあれば知らせる状態。先に書いたものを優先する */
const ATTENTION: SessionState[] = ["needs_input", "error", "done"];

const QUIET = new Set<SessionState>(["idle", "unknown"]);

/**
 * どのグループとセッションをどのパッドに出すかを決める。
 *
 * JetBrains Airの一覧と同じ並びにする。グループは作った順、その中のセッションはグループに入れた順で、
 * どちらもセッションが動いても入れ替わらない。グループに入っていないものは、最後にまとめる。
 * ただし過去のものがすべて届くので、作業中か、用事のあるものだけにする。
 */
export class Pads {
  /** 届いた順に並ぶ */
  #sessions = new Map<string, Session>();
  #info = new Map<string, SessionInfo>();
  /** 選んだグループのid。そのグループがなくなっている間は、先頭を選んだものとして扱う */
  #selected: string | null | undefined;
  #page = 0;

  /** 一覧で作り直す。前からあるセッションの順番は変えない */
  reset(sessions: StatusSnapshot["sessions"]): void {
    const latest = new Map(sessions.map((e) => [keyOf(e), e]));
    for (const key of this.#sessions.keys()) if (!latest.has(key)) this.#sessions.delete(key);
    this.#info.clear();
    for (const [key, { agent, sessionId, state, info }] of latest) {
      this.#sessions.set(key, { agent, sessionId, state });
      if (info) this.#info.set(key, info);
    }
  }

  update({ agent, sessionId, state }: StatusEvent): void {
    const key = keyOf({ agent, sessionId });
    if (state === "ended") {
      this.#sessions.delete(key);
      this.#info.delete(key);
    } else this.#sessions.set(key, { agent, sessionId, state });
  }

  updateInfo(event: InfoEvent): void {
    this.#info.set(keyOf(event), event);
  }

  /** パッドごとに見せる状態。空きは null */
  states(): (SessionState | null)[] {
    const { groups, current, page } = this.#view();
    const top = groups.map((group) => {
      const states = group.sessions.map((s) => this.#shown(s));
      // 用事がなければ、選んでいるものを点灯、ほかを控えめに光らせる
      return ATTENTION.find((state) => states.includes(state)) ?? (group === current ? "running" : "idle");
    });
    const bottom = page.map((s) => this.#shown(s));
    return [top, bottom].flatMap((row) => Array.from({ length: ROW }, (_, i) => row[i] ?? null));
  }

  /**
   * パッドが押されたときの動き。
   * 上段はグループを選ぶ。選んであるものをもう一度押すと、下段を次の4つに切り替える。
   * 下段は、開くセッションを返す。グループなしの id は null。
   */
  press(pad: number): { selected: { id: string | null; name: string } } | { open: OpenRequest } | null {
    const { groups, current, page, pages } = this.#view();
    if (pad >= ROW) {
      const session = page[pad - ROW];
      return session ? { open: { agent: session.agent, sessionId: session.sessionId } } : null;
    }
    const group = groups[pad];
    if (!group) return null;
    this.#page = group === current ? (this.#page + 1) % pages : 0;
    this.#selected = group.id;
    return { selected: { id: group.id, name: group.name } };
  }

  /** 今の選択で見えるもの */
  #view(): { groups: Group[]; current: Group | undefined; page: Session[]; pages: number } {
    const groups = this.#groups().slice(0, ROW);
    const current = groups.find((g) => g.id === this.#selected) ?? groups[0];
    const sessions = current?.sessions ?? [];
    const pages = Math.max(1, Math.ceil(sessions.length / ROW));
    // 数が減って、見ていたところがなくなることがある
    this.#page = Math.min(this.#page, pages - 1);
    return { groups, current, page: sessions.slice(this.#page * ROW, (this.#page + 1) * ROW), pages };
  }

  #groups(): Group[] {
    const groups = new Map<string, Group>();
    const ungrouped: Session[] = [];
    for (const [key, session] of this.#sessions) {
      const group = this.#info.get(key)?.group;
      if (!group) {
        if (!QUIET.has(this.#shown(session))) ungrouped.push(session);
        continue;
      }
      const found = groups.get(group.id);
      if (found) found.sessions.push(session);
      else groups.set(group.id, { id: group.id, name: group.name, sessions: [session] });
    }
    const assignedAt = (s: Session) => this.#info.get(keyOf(s))?.group?.assignedAt ?? "";
    for (const { sessions } of groups.values()) sessions.sort((a, b) => compare(assignedAt(a), assignedAt(b)));
    // Airのグループのidは、文字の順に並べると作った順になる
    const sorted = [...groups.values()].sort((a, b) => compare(a.id!, b.id!));
    return ungrouped.length > 0 ? [...sorted, { id: null, name: "グループなし", sessions: ungrouped }] : sorted;
  }

  /** 読み終えた done は、もう知らせなくてよいので idle として見せる */
  #shown(session: Session): SessionState {
    return session.state === "done" && this.#info.get(keyOf(session))?.unread === false ? "idle" : session.state;
  }
}
