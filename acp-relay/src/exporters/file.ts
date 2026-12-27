import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { join } from "node:path";
import type { Exporter, ReportError } from "../pipeline/interfaces.ts";

/** 起動ごとに新しいファイルを作り、1行1件のJSONで書く。1度失敗したら、以後は書かない */
export class FileExporter implements Exporter<object> {
  #stream: WriteStream | null = null;

  constructor(dir: string, agentName: string, report: ReportError) {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    } catch (e) {
      report(e as Error);
      return;
    }
    const startedAt = new Date().toISOString().replace(/[:.]/g, "-");
    const path = join(dir, `${startedAt}-${agentName}-${process.pid}.jsonl`);
    this.#stream = createWriteStream(path, { flags: "wx", mode: 0o600 });
    this.#stream.on("error", (e) => {
      this.#stream = null;
      report(e);
    });
  }

  export(value: object): void {
    this.#stream?.write(JSON.stringify(value) + "\n");
  }

  close(): Promise<void> {
    const stream = this.#stream;
    if (!stream) return Promise.resolve();
    return new Promise((resolve) => {
      stream.once("close", resolve);
      stream.end();
    });
  }
}
