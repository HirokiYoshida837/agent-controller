import type { Exporter } from "../pipeline/interfaces.ts";

const INTERVAL_MS = 30_000;

type SessionEvent = { sessionId: string; state?: string };

/**
 * セッションごとに最後に出したものを、定期的に出し直す。
 *
 * 送り先が後から起動したり、起動し直したりしても、少し待てば今の内容が揃う。
 * 出し直すときも中身と時刻は変えないので、受け取る側は前と同じものだと分かる。
 */
export class ResendExporter<T extends SessionEvent> implements Exporter<T> {
  #inner: Exporter<T>;
  #last = new Map<string, T>();
  #timer: NodeJS.Timeout;

  constructor(inner: Exporter<T>, intervalMs = INTERVAL_MS) {
    this.#inner = inner;
    this.#timer = setInterval(() => this.#last.forEach((value) => inner.export(value)), intervalMs).unref();
  }

  export(value: T): void {
    if (value.state === "ended") this.#last.delete(value.sessionId);
    else this.#last.set(value.sessionId, value);
    this.#inner.export(value);
  }

  close(): Promise<void> {
    clearInterval(this.#timer);
    return this.#inner.close();
  }
}
