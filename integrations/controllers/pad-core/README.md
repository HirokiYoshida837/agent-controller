# pad-core

8つのパッドを持つコントローラーに共通の部分です。単体では動きません。[ddj-400-connector](../ddj-400-connector/) と [browser-pads](../browser-pads/) が使います。

| ファイル | 内容 |
|---|---|
| [pads.ts](src/pads.ts) | どのグループとセッションを、どのパッドに出すか |
| [lights.ts](src/lights.ts) | 状態ごとの光り方 |
| [hub.ts](src/hub.ts) | status-hubとの通信 |
| [run.ts](src/run.ts) | 上の3つをつなぎ、動かし続ける |
| [surface.ts](src/surface.ts) | コントローラーごとに実装するもの |

コントローラーを増やすときは、`Surface` を実装して `run` に渡します。
