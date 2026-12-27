export type Side = "client" | "agent";

/** 中継中に通ったメッセージのコピー */
export type AcpRecord = {
  /** 通った時刻(ISO 8601) */
  at: string;
  /** 送った側 */
  from: Side;
  message: unknown;
};

/**
 * 流れてくるバイト列を1行ずつ読み、レコードにして渡す関数を返す。
 * JSONでない行は無視する。ここで何が起きても中継には影響させない。
 */
export function createTap(from: Side, onRecord: (record: AcpRecord) => void): (chunk: Buffer) => void {
  let rest: Buffer[] = [];
  return (chunk) => {
    let start = 0;
    for (let end; (end = chunk.indexOf(0x0a, start)) >= 0; start = end + 1) {
      // 文字の途中で分割されて届くことがあるので、行が揃ってから文字列にする
      const line = Buffer.concat([...rest, chunk.subarray(start, end)]).toString("utf8");
      rest = [];
      try {
        onRecord({ at: new Date().toISOString(), from, message: JSON.parse(line) });
      } catch {}
    }
    if (start < chunk.length) rest.push(chunk.subarray(start));
  };
}
