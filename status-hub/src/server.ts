import type { InfoEvent, OpenRequest, SelectGroupRequest, StatusEvent } from "agent-controller-core";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { parseInfoEvent, parseOpenRequest, parseSelectGroupRequest, parseStatusEvent } from "./parse.ts";
import { StatusStore } from "./store.ts";
import { StatusStream } from "./stream.ts";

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

async function readEvent<T>(req: IncomingMessage, parse: (text: string) => T): Promise<T> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new HttpError(413, "大きすぎます");
    chunks.push(chunk);
  }
  try {
    return parse(Buffer.concat(chunks).toString("utf8"));
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

/**
 * POST /status         状態を1件受け取る
 * POST /info           未読、タイトル、グループを1件受け取る
 * POST /open           セッションを開く頼みを受け取り、IntelliJのプラグインに流す
 * POST /select-group   グループを選ぶ頼みを受け取り、IntelliJのプラグインに流す
 * GET  /status         今の状態の一覧を返す
 * GET  /status/stream  今の状態の一覧と、その後の変化をSSEで流し続ける
 */
export function createHub(
  onEvent: (event: StatusEvent) => void,
  onInfo: (event: InfoEvent) => void = () => {},
  onOpen: (request: OpenRequest) => void = () => {},
  onSelectGroup: (request: SelectGroupRequest) => void = () => {},
): Server {
  const store = new StatusStore();
  const stream = new StatusStream();
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body) + "\n");
    try {
      rejectBrowsers(req);
      switch (`${req.method} ${req.url}`) {
        case "GET /status":
          reply(200, store.snapshot());
          break;
        case "GET /status/stream":
          stream.subscribe(res, store.snapshot());
          break;
        case "POST /status": {
          const event = await readEvent(req, parseStatusEvent);
          if (store.put(event)) {
            stream.publish(event);
            onEvent(event);
          }
          reply(200, { ok: true });
          break;
        }
        case "POST /info": {
          const event = await readEvent(req, parseInfoEvent);
          if (store.putInfo(event)) {
            stream.publishInfo(event);
            onInfo(event);
          }
          reply(200, { ok: true });
          break;
        }
        case "POST /open": {
          const request = await readEvent(req, parseOpenRequest);
          const airId = store.airId(request);
          if (airId === undefined) throw new HttpError(404, "Airの一覧に、そのセッションはありません");
          stream.publishOpen({ airId });
          onOpen(request);
          reply(200, { ok: true }); // 流しただけで、開けたかどうかは分からない
          break;
        }
        case "POST /select-group": {
          const request = await readEvent(req, parseSelectGroupRequest);
          if (!store.hasGroup(request.groupId)) throw new HttpError(404, "そのグループはありません");
          stream.publishSelectGroup(request);
          onSelectGroup(request);
          reply(200, { ok: true }); // 流しただけで、選べたかどうかは分からない
          break;
        }
        default:
          throw new HttpError(404, "ありません");
      }
    } catch (e) {
      reply(e instanceof HttpError ? e.status : 500, { error: (e as Error).message });
    }
  });
  const close = server.close.bind(server);
  // SSEの接続は自分からは終わらないので、サーバーを閉じるときに一緒に終える
  server.close = (callback) => {
    stream.close();
    return close(callback);
  };
  return server;
}
