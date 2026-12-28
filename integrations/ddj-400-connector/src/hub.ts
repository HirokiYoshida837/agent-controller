import type { InfoEvent, OpenRequest, SelectGroupRequest, StatusEvent, StatusSnapshot } from "agent-controller-core";

/** status-hubは15秒ごとにpingを送る。これだけ何も届かなければ切れたとみなす */
const SILENCE_MS = 40_000;

export type HubMessage =
  | { type: "snapshot"; data: StatusSnapshot }
  | { type: "status"; data: StatusEvent }
  | { type: "info"; data: InfoEvent };

/** SSEにつなぎ、切れるまで届いたものを順に返す。つながらなければ例外を投げる */
export async function* subscribe(url: string): AsyncGenerator<HubMessage> {
  const abort = new AbortController();
  const giveUp = () => abort.abort(new Error("status-hubから何も届かなくなりました"));
  let timer = setTimeout(giveUp, SILENCE_MS);
  try {
    const response = await fetch(url, { signal: abort.signal });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    let buffer = "";
    for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
      clearTimeout(timer);
      timer = setTimeout(giveUp, SILENCE_MS);
      const frames = (buffer + text).split("\n\n");
      buffer = frames.pop()!;
      for (const frame of frames) {
        const message = parse(frame);
        if (message) yield message;
      }
    }
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

/** セッションをエディタで開くよう、status-hubに頼む。開けたかどうかは分からない */
export const requestOpen = (streamUrl: string, request: OpenRequest) => post(new URL("../open", streamUrl), request);

/** Airの一覧でグループを選ぶよう、status-hubに頼む。選べたかどうかは分からない */
export const requestSelectGroup = (streamUrl: string, request: SelectGroupRequest) =>
  post(new URL("../select-group", streamUrl), request);

async function post(url: URL, request: object): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/** pingや知らないイベントは null */
function parse(frame: string): HubMessage | null {
  const field = (name: string) =>
    frame.split("\n").find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
  const type = field("event");
  const data = field("data");
  if (data === undefined || (type !== "snapshot" && type !== "status" && type !== "info")) return null;
  return { type, data: JSON.parse(data) } as HubMessage;
}
