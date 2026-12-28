# browser-pads

ブラウザのページに出した8つのパッドを、コントローラーとして使うプログラムです。DDJ-400がなくても、光り方と、押したときの動きを試せます。

## 使い方

リポジトリの直下で、[status-hub](../../../status-hub/) とは別のターミナルで動かします。どちらを先に起動しても構いません。

```bash
node integrations/controllers/browser-pads/src/main.ts
```

`http://127.0.0.1:4710` を開き、クリックか、キーの1〜8で押します。ポートは `--port`、status-hubの場所は `--hub` で変えられます。

- 割り当てと光り方は、[ddj-400-connector](../ddj-400-connector/README.md) と同じです。どちらも [pad-core](../pad-core/) を使います。
- ddj-400-connectorと同時に動かせます。選んでいるグループは、それぞれ別です。
- `--test` を付けると、status-hubなしですべての光り方を見られます。
- ページはこのPCからだけ開けます。ほかのWebサイトからの要求は断ります。
