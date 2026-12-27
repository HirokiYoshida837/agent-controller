import type { AcpRecord, Side } from "./pipeline/interfaces.ts";

/**
 * 流れてくるバイト列を1行ずつ読み、レコードにして渡す関数を返す。
 * JSONでない行は無視する。
 */
export function createTap(from: Side, onRecord: (record: AcpRecord) => void): (chunk: Buffer) => void {
  let rest: Buffer[] = [];
  return (chunk) => {
    let start = 0;
    for (let end; (end = chunk.indexOf(0x0a, start)) >= 0; start = end + 1) {
      // 文字の途中で分割されて届くことがあるので、行が揃ってから文字列にする
      const line = Buffer.concat([...rest, chunk.subarray(start, end)]).toString("utf8");
      rest = [];
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      onRecord({ at: new Date().toISOString(), from, message });
    }
    if (start < chunk.length) rest.push(chunk.subarray(start));
  };
}
