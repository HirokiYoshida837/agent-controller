# status-hub

複数の [acp-relay](../acp-relay/) からセッションの状態を受け取る、簡易サーバーです。

まだ実装はありません。以下は設計です。

```
acp-relay ─┐
acp-relay ─┼─ 状態の変化 ─▶ status-hub ─▶ 外部のhook(Discordなど)
acp-relay ─┘
```

## やること

- acp-relayから、状態の変化を1件ずつ受け取る
- セッションごとに、最後に届いた状態を持つ
- 届いた状態を、設定された外部のhookに渡す

受け取るデータの型は [agent-controller-core](../agent-controller-core/) にあります。

## やらないこと

複雑な処理は持たせません。

- 状態の判定(acp-relayの役割)
- 会話の全文の保存(acp-relayのfile exporterの役割)
- エージェントの起動とACPの中継(acp-relayの役割)

## 未決定

必要になったら、設計を詳しくする中で決めます。

- 受信方法(HTTPのPOSTを想定)
- 外部のhookに渡す状態と項目
- 送信に失敗したときや、status-hubを再起動したときの状態のずれをどう扱うか
- acp-relayが強制終了され、`ended` が届かないときの扱い
