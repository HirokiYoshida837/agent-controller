# agent-controller

ACP(Agent Client Protocol)を介してClaude CodeなどのAIエージェントに命令を出しながら、その入出力をACPの層で取得し、ログへの記録や外部へのステータス通知に使うためのリポジトリです。

複数のプロジェクトを、ディレクトリごとに分けて置いています。

## 構成

| ディレクトリ | 役割 | 状態 |
|---|---|---|
| [acp-interceptor](acp-interceptor/) | AIエージェントをwrapし、ACPの入出力をinterceptして送り出す | 未実装 |
| [collector-server](collector-server/) | interceptしたデータを集め、ログ保存や外部hookへの通知を行う簡易サーバー | 未実装 |

## 全体像

```
ACPクライアント(IDE、CLIなど)
      │ ▲
      ▼ │  ACP(標準入出力のJSON-RPC)
acp-interceptor ───── イベント ─────▶ collector-server
      │ ▲                                   │
      ▼ │  ACP                              ├─▶ ログ
AIエージェント(Claude Codeなど)             └─▶ 外部のステータスhook
```

## 方針

- 中継を最優先にします。記録や送信に失敗しても、クライアントとエージェントの通信は止めません。
- interceptorは取得と送信だけを行い、保存と通知はサーバーに任せます。
- ACPの入出力には会話の内容やファイルの中身が含まれます。外部に通知する項目は、明示的に選んだものに限ります。

## 関連

先行の試作が、別リポジトリの `develop-hub/acp-status` にあります。wrapperで状態を取得し、MIDI機器(DDJ-400)で表示と操作を行うものです。
