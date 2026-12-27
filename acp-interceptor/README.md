# acp-interceptor

ACPクライアントとAIエージェントの間に入り、入出力を中継しながらinterceptするwrapperです。まだ実装はありません。

## やること

- 任意のACPエージェントを子プロセスとして起動し、標準入出力を中継する
- 両方向のメッセージを読み取り、セッションの状態(待機、実行中、入力待ち、完了、エラー)を判定する
- 取得したデータを [collector-server](../collector-server/) に送る

## やらないこと

- ログの保存と外部への通知(collector-serverの役割)

## 参考

中継と状態判定は、別リポジトリの試作 `develop-hub/acp-status/acp-tap.mjs` に動く実装があります。

## 未決定

- acp-tap.mjs を移して育てるか、新しく書くか
- 送るデータの範囲(状態だけか、メッセージ全文か)
