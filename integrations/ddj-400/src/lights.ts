import type { SessionState } from "agent-controller-core";

/** 点灯と消灯の長さ(ミリ秒)を交互に並べたもの。繰り返す */
type Pattern = number[];

const LIT_BRIEFLY: Pattern = [100, 2900];
const PATTERNS: Record<Exclude<SessionState, "ended">, Pattern | "on"> = {
  running: "on",
  needs_input: [150, 150],
  done: [1000, 1000],
  error: [100, 100, 100, 700],
  idle: LIT_BRIEFLY,
  unknown: LIT_BRIEFLY,
};

/** その時刻に光っているべきか */
export function isLit(state: SessionState | null, now: number): boolean {
  if (state === null || state === "ended") return false;
  const pattern = PATTERNS[state];
  if (pattern === "on") return true;
  let rest = now % pattern.reduce((a, b) => a + b);
  for (const [i, length] of pattern.entries()) {
    if (rest < length) return i % 2 === 0;
    rest -= length;
  }
  return false;
}
