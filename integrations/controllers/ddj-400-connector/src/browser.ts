import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { PAD_COUNT } from "./pads.ts";
import type { Surface } from "./surface.ts";

const PAGE = join(import.meta.dirname, "browser.html");
const MAX_BODY_BYTES = 1024;
/** ページに書いたもの以外は読み込ませない */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'";

/**
 * 機器がなくても試せるように、パッドをブラウザのページに出す。クリックがパッドの代わりになる。
 *
 * GET  /        ページ
 * GET  /lights  パッドの光を、変わるたびにSSEで流す
 * POST /press   押されたパッドの番号を受け取る
 */
export class Browser implements Surface {
  #server: Server;
  #viewers = new Set<ServerResponse>();
  #lights = JSON.stringify(Array(PAD_COUNT).fill(false));
  #handler: (pad: number) => void = () => {};

  private constructor() {
    this.#server = createServer((req, res) => void this.#answer(req, res));
  }

  /** ポートが使えなければ例外を投げる */
  static async open(port: number): Promise<Browser> {
    const browser = new Browser();
    browser.#server.listen(port, "127.0.0.1");
    await once(browser.#server, "listening");
    return browser;
  }

  get url(): string {
    const address = this.#server.address();
    return `http://127.0.0.1:${typeof address === "object" ? address?.port : ""}`;
  }

  onPress(handler: (pad: number) => void): void {
    this.#handler = handler;
  }

  show(lit: boolean[]): void {
    const lights = JSON.stringify(lit);
    if (lights === this.#lights) return;
    this.#lights = lights;
    for (const res of this.#viewers) res.write(`data: ${lights}\n\n`);
  }

  close(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  async #answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number) => res.writeHead(status).end();
    if (!this.#isOwnPage(req)) return void reply(403);
    switch (`${req.method} ${req.url}`) {
      case "GET /":
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY });
        res.end(readFileSync(PAGE));
        return;
      case "GET /lights":
        res.on("close", () => this.#viewers.delete(res));
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(`data: ${this.#lights}\n\n`);
        this.#viewers.add(res);
        return;
      case "POST /press": {
        const pad = await readPad(req).catch(() => null);
        if (pad === null) return void reply(400);
        this.#handler(pad);
        return void reply(204);
      }
      default:
        reply(404);
    }
  }

  /** ほかのWebサイトから、見たり押したりされるのを防ぐ */
  #isOwnPage({ headers }: IncomingMessage): boolean {
    const own = [this.url, this.url.replace("127.0.0.1", "localhost")];
    return own.includes(`http://${headers.host}`) && (headers.origin === undefined || own.includes(headers.origin));
  }
}

async function readPad(req: IncomingMessage): Promise<number | null> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > MAX_BODY_BYTES) return null;
  }
  const pad: unknown = JSON.parse(text);
  return Number.isInteger(pad) && (pad as number) >= 0 && (pad as number) < PAD_COUNT ? (pad as number) : null;
}
