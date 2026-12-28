import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const PAGE = join(import.meta.dirname, "page.html");
/** ページに書いたもの以外は読み込ませない */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'";

/**
 * GET /        ページ
 * GET /stream  status-hubのSSEを、そのままページに流す
 *
 * status-hubは、ブラウザで開いたWebページからの接続を断る。作業フォルダのパスや題名が含まれるためで、
 * ここでも自分のページ以外には見せない。
 */
export function createStatusPage(hubStream: string): Server {
  return createServer(async (req, res) => {
    if (!isOwnPage(req)) return void res.writeHead(403).end();
    switch (`${req.method} ${req.url}`) {
      case "GET /":
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY });
        return void res.end(readFileSync(PAGE));
      case "GET /stream":
        return forward(hubStream, res);
      default:
        res.writeHead(404).end();
    }
  });
}

/** どちらかが切れたら、もう片方も終える。つなぎ直すのはページ */
async function forward(hubStream: string, res: ServerResponse): Promise<void> {
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    const hub = await fetch(hubStream, { signal: abort.signal });
    if (!hub.ok || !hub.body) throw new Error(`HTTP ${hub.status}`);
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
    await pipeline(Readable.fromWeb(hub.body as Parameters<typeof Readable.fromWeb>[0]), res);
  } catch {
    if (res.headersSent) res.destroy();
    else res.writeHead(502).end();
  }
}

function isOwnPage({ headers, socket }: IncomingMessage): boolean {
  const own = [`127.0.0.1:${socket.localPort}`, `localhost:${socket.localPort}`];
  return own.includes(headers.host ?? "") && (headers.origin === undefined || own.includes(headers.origin.replace("http://", "")));
}
