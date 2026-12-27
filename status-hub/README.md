# status-hub

複数の [acp-relay](../acp-relay/) からセッションの状態を受け取る、簡易サーバーです。

```
acp-relay ─┐
acp-relay ─┼─ 状態の変化 ─▶ status-hub ─▶ 外部との連携(将来)
acp-relay ─┘
```

今できるのは、状態の受け取りと、今の一覧を返すことです。

## 使い方

```bash
node status-hub/src/main.ts            # 既定のポートは4700
node status-hub/src/main.ts --port 5000
```

届いた状態を1行ずつ表示します。acp-relayの設定ファイルには、送り先として `"statusHub": "http://127.0.0.1:4700/status"` を書いておきます。

今の一覧を見ます。

```bash
curl http://127.0.0.1:4700/status
```

| | 内容 |
|---|---|
| `POST /status` | [StatusEvent](../agent-controller-core/src/status.ts) を1件受け取る |
| `GET /status` | セッションごとの、最後に届いた状態を `{ "sessions": [...] }` で返す |

- 状態はメモリにだけ持ちます。再起動すると消え、次に状態が変わったセッションから順に戻ります。
- `ended` が届いたセッションは一覧から消します。
- このPCの中からだけ接続できます。一覧には作業フォルダのフルパスが含まれるため、Webページからの要求は断ります。

## やらないこと

複雑な処理は持たせません。

- 状態の判定(acp-relayの役割)
- 会話の全文の保存
- エージェントの起動とACPの中継(acp-relayの役割)

## 今は入れないもの

まず簡単な形で動かし、必要になったら考えます。

- 外部との連携(MIDIコントローラーを光らせる、Discordに通知するなど)
- HTTP以外の受け取り方(JSON-RPC、gRPCなど)
- 送れなかった状態を溜めておき、まとめて送り直すこと
- 状態の履歴の保存と集計
- acp-relayが強制終了され、`ended` が届かなかったセッションの片付け(同じセッションを開き直すと正しい状態に戻る。開き直さなければ一覧に残り、status-hubを再起動すると消える)
