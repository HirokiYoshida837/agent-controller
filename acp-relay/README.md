# acp-relay

ACPクライアントとAIエージェントの間に入る中継プログラムです。クライアントからは、普通のACPエージェントに見えます。

まだ実装はありません。以下は設計です。

## 構成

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

## 使い方のイメージ

クライアントには、次のコマンドをエージェントとして登録します。

```
acp-relay --agent claude
```

設定ファイルの案です。

```yaml
agents:
  claude: { command: node, args: [path/to/claude-agent-acp/dist/index.js] }
  codex:  { command: path/to/codex-acp }

processors:
  redact: {}         # 秘密情報を取り除く
  session-state: {}  # セッションの状態を判定する

exporters:
  file:       { path: ./logs }
  status-hub: { url: http://127.0.0.1:4700 }
  otlp:       { endpoint: http://127.0.0.1:4318 }

pipelines:
  log:       { processors: [redact], exporters: [file] }
  status:    { processors: [session-state], exporters: [status-hub] }
  telemetry: { processors: [session-state], exporters: [otlp] }
```

接続先は、ACPで話せる必要があります。Claude Codeには `@agentclientprotocol/claude-agent-acp` を挟みます。Codexで使うアダプターは未確認です。

## やらないこと

- 中継するメッセージの書き換えや、承認の代行
- 複数の接続の集約と、外部hookへの通知(status-hubの役割)

## 未決定

- 設定ファイルの形式と置き場所
- テレメトリーで取る項目
