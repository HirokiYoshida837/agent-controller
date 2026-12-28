import type { Exporter, ReportError } from "../pipeline/interfaces.ts";

const TIMEOUT_MS = 2000;
const MAX_WAITING = 1000;

/** 1件ずつ、届いた順にJSONでPOSTする。送れなかったものは再送せずに捨てる */
export class HttpExporter implements Exporter<object> {
  #url: string;
  #report: ReportError;
  #waiting: object[] = [];
  #sending: Promise<void> | null = null;

  constructor(url: string, report: ReportError) {
    this.#url = url;
    this.#report = report;
  }

  export(value: object): void {
    this.#waiting.push(value);
    // 送り先が遅いときに溜まり続けないよう、古いものから捨てる
    if (this.#waiting.length > MAX_WAITING) this.#waiting.shift();
    this.#sending ??= this.#sendAll();
  }

  async close(): Promise<void> {
    await this.#sending;
  }

  async #sendAll(): Promise<void> {
    for (let value; (value = this.#waiting.shift()); ) {
      try {
        const response = await fetch(this.#url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(value),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        await response.arrayBuffer();
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
      } catch (e) {
        this.#report(e as Error);
      }
    }
    this.#sending = null;
  }
}
