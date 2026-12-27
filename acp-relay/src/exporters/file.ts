import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";

export type FileExporter = {
  write(value: object): void;
  /** 書き終えるまで待つ */
  close(): Promise<void>;
};

/** 起動ごとに新しいファイルを作り、1行1件のJSONで書く。失敗しても例外は投げず、onError を1度だけ呼ぶ */
export function createFileExporter(dir: string, agent: string, onError: (error: Error) => void): FileExporter {
  const nothing: FileExporter = { write() {}, async close() {} };
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch (e) {
    onError(e as Error);
    return nothing;
  }
  const startedAt = new Date().toISOString().replace(/[:.]/g, "-");
  const stream = createWriteStream(join(dir, `${startedAt}-${agent}-${process.pid}.jsonl`), { flags: "wx", mode: 0o600 });
  let failed = false;
  stream.on("error", (e) => {
    if (!failed) onError(e);
    failed = true;
  });
  return {
    write(value) {
      if (!failed) stream.write(JSON.stringify(value) + "\n");
    },
    close: () =>
      new Promise((resolve) => {
        if (stream.closed) return resolve();
        stream.once("close", resolve);
        stream.end();
      }),
  };
}
