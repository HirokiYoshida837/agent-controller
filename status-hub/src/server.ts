import type { StatusEvent } from "agent-controller-core";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { parseStatusEvent } from "./parse.ts";
import { StatusStore } from "./store.ts";

const MAX_BODY_BYTES = 64 * 1024;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** ブラウザで開いたWebページから、読み書きされるのを防ぐ */
function rejectBrowsers({ headers }: IncomingMessage): void {
  const host = headers.host?.replace(/:\d+$/, "");
  if (headers.origin !== undefined || (host !== "127.0.0.1" && host !== "localhost"))
    throw new HttpError(403, "このPCのプログラムからだけ使えます");
}

async function readEvent(req: IncomingMessage): Promise<StatusEvent> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new HttpError(413, "大きすぎます");
    chunks.push(chunk);
  }
  try {
    return parseStatusEvent(Buffer.concat(chunks).toString("utf8"));
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

/**
 * POST /status  状態を1件受け取る
 * GET  /status  今の状態の一覧を返す
 */
export function createHub(onEvent: (event: StatusEvent) => void): Server {
  const store = new StatusStore();
  return createServer(async (req, res) => {
    const reply = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body) + "\n");
    try {
      rejectBrowsers(req);
      if (req.url !== "/status") throw new HttpError(404, "ありません");
      if (req.method === "GET") reply(200, { sessions: store.list() });
      else if (req.method === "POST") {
        const event = await readEvent(req);
        store.put(event);
        onEvent(event);
        reply(200, { ok: true });
      } else throw new HttpError(405, "GETかPOSTを使ってください");
    } catch (e) {
      reply(e instanceof HttpError ? e.status : 500, { error: (e as Error).message });
    }
  });
}
