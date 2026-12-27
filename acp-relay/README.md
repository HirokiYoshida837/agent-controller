# acp-relay

ACPクライアントとAIエージェントの間に入る中継プログラムです。クライアントからは、普通のACPエージェントに見えます。

今できるのは、中継と、通ったメッセージの要約をファイルに記録することです。状態の判定、status-hubへの送信、テレメトリーはまだありません。

## 使い方

Node.js 24以降が必要です。リポジトリの直下で `npm install` を済ませておきます。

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

   Windowsでは `npx.cmd` のような `.cmd` を直接起動できません。`node` とJSファイルのパスを書いてください。

2. ACPクライアントに、次のコマンドをエージェントとして登録します。

   ```
   node C:/path/to/agent-controller/acp-relay/src/main.ts --agent claude
   ```

別の設定ファイルを使うときは `--config PATH` を付けます。

## 記録

`~/.agent-controller/logs/` に、起動ごとに1つのJSONLファイルを作ります。場所は設定の `logDir` で変えられます。

```json
{"at":"2026-12-27T11:18:09.108Z","from":"client","type":"request","id":2,"method":"session/prompt","sessionId":"..."}
```

記録するのは、時刻、送った側、種類、リクエスト番号、メソッド名、セッションID、更新の種類、終了理由、エラー番号だけです。会話の本文、ファイルの中身、パス、MCPの設定は記録しません。項目は [summary.ts](src/processors/summary.ts) で選んでいます。

古いファイルは自動では消えません。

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
└── exporters/         Exporterの実装
```

出力を増やすときは、次のようにします。

1. 出したい形に変える `Processor` を `processors/` に作る
2. 新しい出力先なら、`Exporter` を `exporters/` に作る
3. `pipelines.ts` で組み合わせる

守る約束は [interfaces.ts](src/pipeline/interfaces.ts) に書いてあります。

## やらないこと

- 中継するメッセージの書き換えや、承認の代行
- 複数の接続の集約と、外部hookへの通知(status-hubの役割)

## 未決定

- 出力先が増えたときの、pipelineの設定方法
- Codexで使うアダプター
- テレメトリーで取る項目
- ログの量を抑える方法(設定でオフにする、細かい `session/update` を省く、古いファイルを消す)
