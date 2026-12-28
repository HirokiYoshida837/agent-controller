# agent-controller-core

複数のプロジェクトで共有する型定義です。実行時の処理は置きません。

| ファイル | 内容 |
|---|---|
| [src/status.ts](src/status.ts) | [acp-relay](../acp-relay/) が [status-hub](../status-hub/) に送るデータと、status-hubが返す一覧 |

```ts
import type { StatusEvent } from "agent-controller-core";
```

acp-relayは、セッションの状態が変わるたびに `StatusEvent` を1件送ります。状態の判定はacp-relayが行い、status-hubは届いた状態をそのまま扱います。
