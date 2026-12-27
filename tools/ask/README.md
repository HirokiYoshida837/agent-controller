# ask

[acp-relay](../../acp-relay/) 経由でエージェントに指示を1つ送り、返答を表示します。先にacp-relayの設定ファイルが必要です。

```bash
./tools/ask/ask.ts "このリポジトリを3行で説明して"
cat instruction.txt | ./tools/ask/ask.ts --cwd ~/some-project   # 指示をファイルから渡す
./tools/ask/ask.ts --mode default "test.txtを作って"   # 操作のたびに確認する
```

PowerShellでは `node tools/ask/ask.ts "..."` とします。オプションは `--help` で見られます。

- 標準出力に出るのは返答の本文だけです。`> answer.txt` やパイプでそのまま使えます。
- 確認には番号で答えます。標準入力が端末でないとき(パイプなど)は、確認をすべて拒否します。
- `--mode` を付けないと、エージェントの既定のモードになります。確認なしで操作が実行されることがあります。
- Ctrl+Cで作業を止めます。
- 終了コードは、正常終了が0、停止が130、それ以外の失敗が1、使い方の誤りが2です。
- 1回ごとに新しいセッションになり、前の会話は引き継ぎません。
