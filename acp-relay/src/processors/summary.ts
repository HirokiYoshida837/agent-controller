import type { AcpRecord, Processor, Side } from "../pipeline/interfaces.ts";

export type Summary = {
  at: string;
  from: Side;
  type: "request" | "notification" | "response";
  id?: string | number;
  /** 応答では、元の要求のメソッド名 */
  method?: string;
  sessionId?: string;
  /** session/update の種類 */
  update?: string;
  stopReason?: string;
  errorCode?: number;
};

/** main: 流れを追うのに要らないものを省く / all: すべて */
export type SummaryLevel = "main" | "all";

/** 定期的な問い合わせと、一覧や使用量の更新 */
const NOISY_METHODS = /^(session\/list|_session\/.*|_?auth\/status_update|quota\/status_update)$/;
/** 返答の断片や、細かい経過の更新。知らない種類は省かずに残す */
const NOISY_UPDATES = new Set([
  "agent_message_chunk",
  "agent_thought_chunk",
  "user_message_chunk",
  "tool_call_update",
  "usage_update",
  "available_commands_update",
  "session_info_update",
  "config_option_update",
]);

const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const otherSide = (side: Side): Side => (side === "client" ? "agent" : "client");

/**
 * 記録してよい項目だけを選び出す。
 * 会話の本文、ファイルの中身、パス、MCPの設定が残らないよう、ここにない項目は捨てる。
 */
export class SummaryProcessor implements Processor<Summary> {
  #level: SummaryLevel;
  /** 応答を待っている要求のメソッド名。idは送る側ごとに振られるので、分けて持つ */
  #requests = { client: new Map<unknown, string>(), agent: new Map<unknown, string>() };

  constructor(level: SummaryLevel) {
    this.#level = level;
  }

  process({ at, from, message }: AcpRecord): Summary[] {
    if (typeof message !== "object" || message === null) return [];
    const summary = this.#summarize(at, from, message);
    return this.#level === "main" && isNoise(summary) ? [] : [summary];
  }

  #summarize(at: string, from: Side, message: object): Summary {
    const { id, method: rawMethod, params, result, error } = message as Record<string, any>;
    const validId = typeof id === "string" || typeof id === "number" ? id : undefined;
    let method = text(rawMethod);
    const type = method === undefined ? "response" : validId === undefined ? "notification" : "request";
    if (type === "request") this.#requests[from].set(validId, method!);
    if (type === "response") {
      const waiting = this.#requests[otherSide(from)];
      method = waiting.get(validId);
      waiting.delete(validId);
    }
    return {
      at,
      from,
      type,
      id: validId,
      method,
      sessionId: text(params?.sessionId ?? result?.sessionId),
      update: text(params?.update?.sessionUpdate),
      stopReason: text(result?.stopReason ?? params?.update?.stopReason),
      errorCode: typeof error?.code === "number" ? error.code : undefined,
    };
  }
}

function isNoise({ method, update, errorCode }: Summary): boolean {
  if (errorCode !== undefined) return false; // 失敗は、省く種類のものでも残す
  return NOISY_METHODS.test(method ?? "") || NOISY_UPDATES.has(update ?? "");
}
