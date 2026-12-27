export type Side = "client" | "agent";

/** 中継中に通ったメッセージのコピー。すべてのpipelineの入力になる */
export type AcpRecord = {
  /** 通った時刻(ISO 8601) */
  at: string;
  /** 送った側 */
  from: Side;
  message: unknown;
};

/**
 * レコードを、出力したい形に変える。
 *
 * - 届いた順に1件ずつ呼ばれる。前の内容を覚えておいてもよい
 * - 出力するものがなければ空の配列を返す
 * - 他のpipelineも同じレコードを使うので、受け取った値を書き換えない
 */
export interface Processor<Out> {
  process(record: AcpRecord): Out[];
  /** 中継が終わったときに1度だけ呼ばれる。最後に出すものがあれば返す */
  finish?(): Out[];
}

/**
 * processorの結果を外に出す。
 *
 * - export は待たせずにすぐ戻る。時間のかかる処理は内部で溜めて行う
 * - 後から起きた失敗は、例外ではなくコンストラクタで受け取った関数で知らせる
 */
export interface Exporter<In> {
  export(value: In): void;
  /** 溜めたものを出し終えるまで待つ。以後 export は呼ばれない */
  close(): Promise<void>;
}

/** 失敗を知らせる関数。中継は止めない */
export type ReportError = (error: Error) => void;
