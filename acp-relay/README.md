# acp-relay

ACPクライアントとAIエージェントの間に入る中継プログラムです。クライアントからは、普通のACPエージェントに見えます。

今できるのは、中継と、通ったメッセージの要約の記録です。セッションの状態も判定し、ファイルとstatus-hubに出せます。テレメトリーはまだありません。

## 使い方

次のものが必要です。

- Node.js 24以降。リポジトリの直下で `npm install` を済ませておきます。
- ACPに対応したエージェント。acp-relayには含まれないので、各自で用意します。Claude Codeなら、アダプターの [`@agentclientprotocol/claude-agent-acp`](https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp) を使います。

1. [config.example.json](config.example.json) を `~/.agent-controller/config.json` にコピーし、エージェントの起動コマンドを書きます。

   ```json
   {
     "agents": {
       "claude": {
         "command": "node",
         "args": ["C:/path/to/claude-agent-acp/dist/index.js"]
       }
     }
   }
   ```

   `claude` の部分は、自分で決める名前です。`command` と `args` に書いたものが、そのまま起動されます。

   Windowsでは `npx.cmd` のような `.cmd` を直接起動できません。`node` とJSファイルのパスを書いてください。

2. ACPクライアントに、次のコマンドをエージェントとして登録します。

   ```
   node C:/path/to/agent-controller/acp-relay/src/main.ts --agent claude
   ```

   `--agent` には、1で付けた名前を書きます。PATHの通った `claude` コマンドを指すものではありません。この名前は、ログのファイル名と、状態の `agent` にも使われます。

別の設定ファイルを使うときは `--config PATH` を付けます。

## 記録

`~/.agent-controller/logs/` に、起動ごとに1つのJSONLファイルを作ります。場所は設定の `logDir` で変えられます。

```json
{"at":"2026-12-27T11:18:09.108Z","from":"client","type":"request","id":2,"method":"session/prompt","sessionId":"..."}
```

既定では、流れを追うのに要らないものを省きます。省くのは、IDEからの定期的な問い合わせ(`session/list`、`_session/...`)、返答の断片、ツールの経過、使用量などの更新です。省く種類でも、エラーになった応答は残します。

記録するのは、時刻、送った側、種類、リクエスト番号、メソッド名、セッションID、更新の種類、終了理由、エラー番号だけです。会話の本文、ファイルの中身、パス、MCPの設定は記録しません。項目は [summary.ts](src/processors/summary.ts) で選んでいます。

### 状態

`logs/status/` には、セッションの状態が変わったときだけ1行書きます。形は [StatusEvent](../agent-controller-core/src/status.ts) です。こちらには**作業フォルダのフルパス**(`cwd`)が入ります。

```json
{"agent":"claude","sessionId":"...","cwd":"C:/work/app","state":"needs_input","at":"2026-12-27T11:26:06.956Z"}
```

- 新しいセッションは、最初の指示が送られるまで出しません。タブを開いただけでも作られるためです。
- 以前のセッションを開き直したときは、指示がなくても `idle` を出します。
- サブエージェントは親のセッションに含めます。動いている間は、親の応答が終わっても `running` のままです。
- 停止したときは `idle`、`end_turn` 以外の理由で終わったときは `error` になります。
- acp-relayが強制終了されると、`ended` は出ません。

古いファイルは、どちらも自動では消えません。

### 量を変える

設定ファイルの `logs` で変えられます。省略したときは次の値になります。変更は、次にacp-relayが起動したときから効きます。

```json
{
  "agents": {},
  "logs": { "messages": "main", "status": true }
}
```

| 項目 | 値 |
|---|---|
| `messages` | `"main"`: 上記のものを省く / `"all"`: すべて記録する / `"off"`: 記録しない |
| `status` | `true`: 状態の変化を記録する / `false`: 記録しない |

## status-hubに送る

設定ファイルに `statusHub` を書くと、状態が変わるたびに [status-hub](../status-hub/) に送ります。書かなければ送りません。

```json
{
  "agents": {},
  "statusHub": "http://127.0.0.1:4700/status"
}
```

セッションごとの最後の状態を、30秒ごとに送り直します。status-hubを後から起動しても、30秒ほどで今の状態が揃います。

status-hubが動いていなくても中継には影響しませんが、終了が最大2秒ほど遅れます。動いていない間に終わったセッションの `ended` は届きません。

### 未読、タイトル、グループも送る(JetBrains Air)

`"airInfo": true` を足すと、Airでのセッションの情報も送ります。終わった結果をまだ読んでいないかどうか、タイトル、グループの3つです。どれかが変わるたびに、`statusHub` の隣の `/info` に送ります。

**Airの一覧にあり、アーカイブしていないすべてのセッションが対象です。** まだ開いていないものや、acp-relayを通さないものは、状態もAirから受け取って `statusHub` に送ります。acp-relayを通っているものの状態は、速くて細かいACPのほうを使います。

```json
{
  "agents": {},
  "statusHub": "http://127.0.0.1:4700/status",
  "airInfo": true
}
```

これらはACPのメッセージだけでは分からないので、Airの `air-ide` コマンドから受け取ります。`air-ide session list --watch` を起動したままにして変化の合図にし、合図が来るたびに `air-ide session list --json` で確かめます。処理は [air.ts](src/sources/air.ts) にあります。

- Airから起動されたときだけ動きます。それ以外では何もしません。
- **タイトルには会話の内容が入ることがあります。**
- acp-relayを通さないセッションの `agent` にも、`--agent` の名前が入ります。`airInfo` を有効にしたまま、Airに `--agent` の違うacp-relayを2つ以上登録すると、同じセッションが重なって届きます。
- `air-ide` が使えなくても、中継と状態の送信は続けます。

これを有効にすると、逆向きの頼みも受け取ります。status-hubの `/open` に頼みが届くと、Airの一覧にあるセッションなら `air-ide session open` で開きます([open-requests.ts](src/sources/open-requests.ts))。**開けるのは、IntelliJでプロジェクトとして開いているもののセッションだけです。** Airにフォルダとして追加しただけだと、`air-ide` は成功と返しますが、画面は変わりません(2026.2で確認)。

## 動作確認

Git Bashで実行します。まず1つ指示を送ります。`acp-relay` のコードを変えた後にIDEから試すときは、IDEを再起動してください。

```bash
./tools/ask/ask.ts --mode default "test.txtを作って"
```

最新のログを見ます。

```bash
cat "$(ls -t ~/.agent-controller/logs/*.jsonl | head -1)"          # メッセージの要約
cat "$(ls -t ~/.agent-controller/logs/status/*.jsonl | head -1)"   # 状態の変化
```

IDEから使っている間、状態の変化を見続けます。

```bash
tail -f "$(ls -t ~/.agent-controller/logs/status/*.jsonl | head -1)"
```

## 設計

OpenTelemetry Collectorの考え方を参考に、部品を分けます。

```
            ┌─────────────── acp-relay ───────────────┐
client ◀──▶ │ receiver ◀────── 中継 ──────▶ connector │ ◀──▶ agent
            │                   │ コピー              │
            │                   ▼                     │
            │               processor                 │
            │           ┌───────┼────────┐            │
            │           ▼       ▼        ▼            │
            │      status-hub  file     otlp          │
            │              (exporter)                 │
            └─────────────────────────────────────────┘
```

| 部品 | 役割 |
|---|---|
| receiver | クライアントとの接続を受け持つ。まず標準入出力に対応する |
| connector | 設定で選ばれたエージェントを起動し、接続する |
| processor | コピーしたメッセージを加工する(状態の判定、秘密情報の除去、絞り込みなど) |
| exporter | 加工した結果を出力する |
| pipeline | どのprocessorを通し、どのexporterに出すかの組み合わせ |

pipelineを分けることで、「ログには全文、status-hubには状態だけ」のように、出力先ごとに内容を変えられます。

## 動き

- クライアントが標準入出力で起動するため、接続ごとに1プロセスになります。複数の接続の集約は [status-hub](../status-hub/) が行います。
- 中継は双方向です。メッセージは変更せずに流します。
- exporterごとにキューを持ち、1つの遅れや失敗が中継や他のexporterに影響しないようにします。
- 標準出力はACPの通信に使うため、acp-relay自身のログは標準エラーに出します。
- status-hubに送るデータの型は [agent-controller-core](../agent-controller-core/) にあります。
- 中継にはACPのSDKを使いません。SDKが知らないメッセージも、そのまま流すためです。

## コードの構成

```
src/
├── main.ts            引数と設定を読み、中継を始める
├── config.ts          設定ファイルの読み込みと検査
├── relay.ts           エージェントの起動と双方向の中継
├── tap.ts             コピーを1行ずつ読み、AcpRecordにする
├── pipelines.ts       processorとexporterの組み合わせ
├── pipeline/
│   ├── interfaces.ts  AcpRecord、Processor、Exporterの定義
│   └── pipeline.ts    processorとexporterをつなぎ、失敗を中に閉じ込める
├── processors/        Processorの実装
├── exporters/         Exporterの実装
└── sources/           ACP以外から受け取るもの(Airの情報)
```

出力を増やすときは、次のようにします。

1. 出したい形に変える `Processor` を `processors/` に作る
2. 新しい出力先なら、`Exporter` を `exporters/` に作る
3. `pipelines.ts` で組み合わせる

守る約束は [interfaces.ts](src/pipeline/interfaces.ts) に書いてあります。

## やらないこと

- 中継するメッセージの書き換えや、承認の代行
- エージェントやアダプターの同梱、インストール、更新
- 複数の接続の集約(status-hubの役割)

## 未決定

- 出力先が増えたときの、pipelineの設定方法
- Codexで使うアダプター
- テレメトリーで取る項目
- 古いログファイルを消す方法
- Airの情報を受け取るかどうかを、起動オプションで指定する方法。今は、Airが渡す環境変数の有無([air.ts](src/sources/air.ts) の `startedByAir`)と、設定の `airInfo` で決めている。環境から推測するのをやめ、Airに登録する起動コマンドで明示したい
