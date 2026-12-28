import type { InfoEvent, OpenSessionRequest, SelectGroupRequest, StatusEvent, StatusSnapshot } from "agent-controller-core";
import type { ServerResponse } from "node:http";

const PING_MS = 15_000;
/** 1つの接続に溜めてよい量。超えた相手は切断する */
const MAX_BUFFERED_BYTES = 1024 * 1024;

const frame = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** SSEでつながっている全員に、同じ状態の変化を流す。つなぐことが登録、切れることが解除になる */
export class StatusStream {
  #subscribers = new Set<ServerResponse>();
  #timer = setInterval(() => this.#broadcast(": ping\n\n"), PING_MS).unref();

  /** 最初に今の状態をまとめて送り、以後は変化を流す */
  subscribe(res: ServerResponse, snapshot: StatusSnapshot): void {
    res.on("close", () => this.#subscribers.delete(res));
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
    res.write(frame("snapshot", snapshot));
    this.#subscribers.add(res);
  }

  publish(event: StatusEvent): void {
    this.#broadcast(frame("status", event));
  }

  publishInfo(event: InfoEvent): void {
    this.#broadcast(frame("info", event));
  }

  publishOpen(request: OpenSessionRequest): void {
    this.#broadcast(frame("open", request));
  }

  publishSelectGroup(request: SelectGroupRequest): void {
    this.#broadcast(frame("select-group", request));
  }

  close(): void {
    clearInterval(this.#timer);
    for (const res of this.#subscribers) res.end();
  }

  #broadcast(text: string): void {
    for (const res of this.#subscribers) {
      if (res.writableLength > MAX_BUFFERED_BYTES) {
        this.#subscribers.delete(res);
        res.destroy();
      } else res.write(text);
    }
  }
}
