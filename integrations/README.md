# integrations

[status-hub](../status-hub/) につないで使うプログラムを、役割ごとに分けて置いています。

| フォルダ | 役割 | 今あるもの |
|---|---|---|
| `controllers` | 状態を機器に出し、押されたものを操作の頼みに変える | [ddj-400-connector](controllers/ddj-400-connector/)、[browser-pads](controllers/browser-pads/)。共通の部分は [pad-core](controllers/pad-core/) |
| `editors` | 操作の頼みを受け取り、エディタで実行する | [intellij-plugin](editors/intellij-plugin/) |
| `viewers` | 状態を画面に出す | [status-page](viewers/status-page/) |
