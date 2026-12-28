# status-hub

複数の [acp-relay](../acp-relay/) からセッションの状態を受け取る、簡易サーバーです。

```
acp-relay ─┐
acp-relay ─┼─ 状態の変化 ─▶ status-hub ─▶ 外部との連携
acp-relay ─┘
```

今できるのは、状態の受け取り、今の一覧を返すこと、変化を流すことです。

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
| `POST /info` | [InfoEvent](../agent-controller-core/src/status.ts) を1件受け取る。JetBrains Airでの未読、タイトル、グループを、acp-relayが送る |
| `POST /open` | [OpenRequest](../agent-controller-core/src/status.ts) を1件受け取り、Airの中でのidにして、つないでいる全員に流す。セッションを開くのは、それを受け取った [IntelliJのプラグイン](../integrations/intellij-plugin/)。Airの情報が届いていないセッションは断る |
| `POST /select-group` | [SelectGroupRequest](../agent-controller-core/src/status.ts) を1件受け取り、つないでいる全員に流す。一覧でグループを選ぶのは、それを受け取った [IntelliJのプラグイン](../integrations/intellij-plugin/) |
| `GET /status` | セッションごとの、最後に届いた状態を [StatusSnapshot](../agent-controller-core/src/status.ts) で返す |
| `GET /status/stream` | 今の一覧と、その後の変化をSSEで流し続ける |

- 状態はメモリにだけ持ちます。再起動すると消えますが、acp-relayが30秒ごとに送り直すので、しばらくすると戻ります。
- 前と同じもの、前より古いもの(`at` で比べる)が届いたときは、受け取るだけで流しません。
- `ended` が届いたセッションは一覧から消します。
- このPCの中からだけ接続できます。一覧には作業フォルダのフルパスが含まれるため、Webページからの要求は断ります。

## 変化を受け取る

```bash
curl -N http://127.0.0.1:4700/status/stream
```

```
event: snapshot
data: {"sessions":[...]}

event: status
data: {"agent":"claude","sessionId":"...","cwd":"...","state":"done","at":"..."}
```

| イベント | 届くとき | 中身 |
|---|---|---|
| `snapshot` | つないだ直後に1回 | `GET /status` と同じ |
| `status` | 状態が変わるたび | `StatusEvent`。閉じたセッションの `ended` も届く |
| `info` | 未読、タイトル、グループのどれかが変わるたび | `InfoEvent`。未読は `done` より少し遅れて届く |
| `open` | セッションを開く頼みが来たとき | `OpenSessionRequest`。開けたかどうかは分からない |
| `select-group` | グループを選ぶ頼みが来たとき | `SelectGroupRequest`。選べたかどうかは分からない |

登録は要りません。つなげば届き始め、切れば止まります。何人でも同時につなげて、全員に同じものが届きます。

受け取る側で必要なことです。

- **切れたらつなぎ直す。** 切れている間の変化は届きません。つなぎ直したときの `snapshot` で、手元の状態を作り直します。
- **通知には `snapshot` を使わない。** つなぎ直すたびに、過去の状態をもう一度通知してしまいます。
- **`:` で始まる行は読み飛ばす。** 15秒ごとに `: ping` が届きます。しばらく何も届かなければ、切れたとみなせます。

受け取りが遅く、1MBを超えて溜まった相手は切断します。

## 動作確認

Git Bashを3つ使い、リポジトリの直下で実行します。

1. status-hubを起動します。コードを変えたときは、Ctrl+Cで止めて起動し直します。

   ```bash
   node status-hub/src/main.ts
   ```

2. 変化を受け取ります。つないだままにしておきます。

   ```bash
   curl -N http://127.0.0.1:4700/status/stream
   ```

3. 状態を変えます。status-hubだけを試すなら、手で1件送ります。

   ```bash
   curl http://127.0.0.1:4700/status -d '{"agent":"test","sessionId":"s1","cwd":null,"state":"running","at":"2026-01-01T00:00:00Z"}'
   ```

   2の画面に `event: status` が出れば成功です。`state` を `ended` にして送ると、一覧から消えます。

   acp-relayから通して試すなら、設定ファイルに `statusHub` を書いたうえで指示を送ります。`running`、`done`、`ended` の順に届きます。

   ```bash
   ./tools/ask/ask.ts "1+1は?"
   ```

   IDEから指示を送っても同じです。

今の一覧は、いつでも `curl http://127.0.0.1:4700/status` で見られます。

## やらないこと

複雑な処理は持たせません。

- 状態の判定(acp-relayの役割)
- 会話の全文の保存
- エージェントの起動とACPの中継(acp-relayの役割)

## 今は入れないもの

まず簡単な形で動かし、必要になったら考えます。

- 外部との連携そのもの。[integrations](../integrations/) に別のプログラムとして置く
- HTTP以外の受け取り方(JSON-RPC、gRPCなど)
- 送れなかった途中の状態を溜めておき、まとめて送り直すこと(最後の状態だけは送り直される)
- 状態の履歴の保存と集計
- acp-relayが強制終了され、`ended` が届かなかったセッションの片付け(同じセッションを開き直すと正しい状態に戻る。開き直さなければ一覧に残り、status-hubを再起動すると消える)
