import type { AcpRecord, Side } from "../tap.ts";

export type Summary = {
  at: string;
  from: Side;
  type: "request" | "notification" | "response";
  id?: string | number;
  method?: string;
  sessionId?: string;
  /** session/update の種類 */
  update?: string;
  stopReason?: string;
  errorCode?: number;
};

const text = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * 記録してよい項目だけを選び出す。
 * 会話の本文、ファイルの中身、パス、MCPの設定が残らないよう、ここにない項目は捨てる。
 */
export function summarize({ at, from, message }: AcpRecord): Summary | null {
  if (typeof message !== "object" || message === null) return null;
  const { id, method, params, result, error } = message as Record<string, any>;
  const validId = typeof id === "string" || typeof id === "number" ? id : undefined;
  return {
    at,
    from,
    type: typeof method !== "string" ? "response" : validId === undefined ? "notification" : "request",
    id: validId,
    method: text(method),
    sessionId: text(params?.sessionId ?? result?.sessionId),
    update: text(params?.update?.sessionUpdate),
    stopReason: text(result?.stopReason ?? params?.update?.stopReason),
    errorCode: typeof error?.code === "number" ? error.code : undefined,
  };
}
