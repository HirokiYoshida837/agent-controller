# agent-controller

ACP(Agent Client Protocol)のクライアントとAIエージェントの間に入り、やりとりを中継しながら、ログ、ステータス通知、テレメトリーに使うデータを取り出すためのリポジトリです。

複数のプロジェクトを、ディレクトリごとに分けて置いています。

| ディレクトリ | 役割 | 状態 |
|---|---|---|
| [acp-relay](acp-relay/) | クライアントとエージェントを中継し、コピーしたデータを加工して出力する | 中継、要約の記録、状態の判定と送信まで実装済み |
| [status-hub](status-hub/) | 複数のacp-relayから状態を集め、今の一覧と変化を提供する | 状態の受け取り、一覧、変化の配信まで実装済み |
| [agent-controller-core](agent-controller-core/) | プロジェクト間で共有する型定義 | 状態の型を定義済み |
| [integrations/controllers/ddj-400-connector](integrations/controllers/ddj-400-connector/) | status-hubから状態を受け取り、DDJ-400のパッドを光らせる。押すとセッションを開く | 第一世代の試作 |
| [integrations/controllers/browser-pads](integrations/controllers/browser-pads/) | ブラウザに出したパッドを、DDJ-400の代わりに使う | 実装済み |
| [integrations/editors/intellij-plugin](integrations/editors/intellij-plugin/) | status-hubから頼みを受け取り、IntelliJでAirのグループを選び、セッションを開く | 第一世代の試作 |
| [integrations/viewers/status-page](integrations/viewers/status-page/) | status-hubから状態を受け取り、ブラウザで一覧する | 実装済み |
| [tools](tools/) | acp-relay経由で指示を送るなど、手元で使うスクリプト | `ask` を実装済み |

## 全体像

![agent-controllerの構成図](docs/architecture.svg)

- **状態の流れ(青):** acp-relayが会話とJetBrains Airから状態を読み取り、status-hubに送ります。ddj-400-connectorがそれを受け取り、パッドを光らせます。status-pageは同じものをブラウザに出します。
- **操作の流れ(オレンジ):** パッドを押すと、status-hubを通ってintellij-pluginに頼みが届きます。intellij-pluginは、一覧でグループを選ぶか、セッションを開きます。

接続先のエージェントは、設定ファイルで選べるようにします。

## 方針

- **中継を最優先にする。** 加工や出力が遅れても失敗しても、クライアントとエージェントの通信は止めません。
- **中継するメッセージは変更しない。** 加工するのはコピーだけです。
- **外部に出す項目は明示的に選ぶ。** ACPのやりとりには、会話の内容、ファイルの中身、認証情報が含まれることがあります。

ACPのProxy Chainsは、まだドラフトのため使いません(2026年12月時点)。

## 開発

TypeScriptで書き、Node.js 24以降でビルドせずに実行します。[integrations/editors/intellij-plugin](integrations/editors/intellij-plugin/) だけはJavaで書き、Gradleでビルドします。

```
npm install
npm run typecheck
npm test
```
