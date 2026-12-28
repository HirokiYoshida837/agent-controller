/**
 * セッションの状態。
 *
 * - idle: 待機中。まだ指示がないか、ユーザーが止めた
 * - running: 作業中
 * - needs_input: 承認や質問への回答を待っている
 * - done: 作業が正常に終わった
 * - error: 作業が正常に終わらなかった
 * - unknown: エージェントが状態を把握できていない
 * - ended: セッションが閉じられたか、acp-relayが終了した
 */
export type SessionState = "idle" | "running" | "needs_input" | "done" | "error" | "unknown" | "ended";

/** セッションの状態が変わるたびに、acp-relayがstatus-hubに1件送る */
export type StatusEvent = {
  /** 設定ファイルでのエージェントの名前(例: claude) */
  agent: string;
  /** ACPのsessionId */
  sessionId: string;
  /** 作業フォルダのフルパス。分からなければ null */
  cwd: string | null;
  /** 変わった後の状態 */
  state: SessionState;
  /** 変わった時刻(ISO 8601) */
  at: string;
};

/** JetBrains Airのセッショングループ */
export type SessionGroup = {
  /** 文字の順に並べると、作った順になる */
  id: string;
  name: string;
  /** セッションをグループに入れた時刻(ISO 8601)。Airの画面では、この順に並ぶ */
  assignedAt: string;
};

/** ACPからは分からない、セッションの情報。JetBrains Airから起動されたときだけ分かる */
export type SessionInfo = {
  /** Airの中でのid。画面でセッションの行を探すのに使う */
  airId: string;
  /** 終わった結果を、まだ読んでいない */
  unread: boolean;
  /** 会話の内容が入ることがある */
  title: string | null;
  /** 入っているセッショングループ */
  group: SessionGroup | null;
};

/** 情報のどれかが変わるたびに、acp-relayがstatus-hubに1件送る。変わっていない項目も入れる */
export type InfoEvent = { agent: string; sessionId: string } & SessionInfo & {
    /** acp-relayが気づいた時刻(ISO 8601) */
    at: string;
  };

/** セッションを開く頼み。status-hubが受け取り、OpenSessionRequest にして流す */
export type OpenRequest = { agent: string; sessionId: string };

/** JetBrains Airでセッションを開く頼み。status-hubがIntelliJのプラグインに流す */
export type OpenSessionRequest = {
  /** SessionInfo の airId */
  airId: string;
};

/** JetBrains Airの一覧でグループを選ぶ頼み。status-hubが受け取り、IntelliJのプラグインに流す */
export type SelectGroupRequest = {
  /** SessionGroup の id */
  groupId: string;
};

/**
 * status-hubが返す、今の状態の一覧。セッションごとに、最後に届いたものが入る。
 * info は、1度も届いていなければ付かない
 */
export type StatusSnapshot = {
  sessions: (StatusEvent & { info?: SessionInfo })[];
};
