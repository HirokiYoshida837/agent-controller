# collector-server

[acp-interceptor](../acp-interceptor/) が取得したデータを集める簡易サーバーです。まだ実装はありません。

## やること

- 複数のinterceptorからイベントを受け取る
- 受け取ったイベントをログに残す
- ステータスの変化を外部のhook(Discordのwebhookなど)に通知する

## やらないこと

- エージェントの起動とACPの中継(acp-interceptorの役割)

## 未決定

- 受信方法(HTTP、WebSocketなど)とイベントの形式
- ログの保存先(JSONL、SQLiteなど)
