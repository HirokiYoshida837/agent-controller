# intellij-plugin

[status-hub](../../status-hub/) から頼みを受け取り、IntelliJ IDEAの「Agent Sessions」の一覧で、JetBrains Airのセッショングループを選ぶプラグインです。[ddj-400](../ddj-400/) の上段のパッドを押すと動きます。

- 一覧が閉じていれば開きます。開いているものを閉じることはありません。
- 入力中の場所は変えません。エディタで入力していれば、そのまま続けられます。
- グループが閉じたプロジェクトの下にあれば、プロジェクトを開いて見せます。
- ウィンドウが複数あれば、最後に使ったものの一覧を動かします。

## 入れ方

Gradleでビルドします。JavaはIntelliJに付いているものを使い、Gradleは初回に自動でダウンロードされるので、先に入れておくものはありません。Git Bashで、このフォルダから実行します。

```bash
export JAVA_HOME="E:/ProgramFiles/IntelliJ IDEA/jbr"
./gradlew buildPlugin
```

IntelliJが別の場所にあれば、`JAVA_HOME` と、[gradle.properties](gradle.properties) の `ideaHome` を変えます。ビルドには、この場所のIntelliJをそのまま使います。

1. IntelliJの `Settings → Plugins → ⚙ → Install Plugin from Disk...` で、できた `build/distributions/agent-controller-plugin-<バージョン>.zip` を選びます。
2. 再起動を求められたら、IntelliJを再起動します。

IntelliJ 2026.3以降が必要です。コードを変えたら、[build.gradle.kts](build.gradle.kts) の `version` を上げてビルドし、同じ手順で入れ直します。

## 動作確認

status-hubを動かし、Airのグループが届いてから、グループのidを送ります。idは `curl http://127.0.0.1:4700/status` で見られます。

```bash
curl http://127.0.0.1:4700/select-group -d '{"groupId":"..."}'
```

動かないときは、IntelliJのログ(`Help → Show Log in Explorer`)で `agentcontroller` を探します。

| ログ | 意味 |
|---|---|
| `connected to status-hub` | status-hubにつながった |
| `no Agent Sessions tool window` | Airの一覧を持つウィンドウがない |
| `session list is not found` | ウィンドウの中に一覧が見つからない |
| `session group is not in the list` | 一覧にそのグループの行がない。`rows` は、見えている行の種類 |

つなぐ先は `http://127.0.0.1:4700/status/stream` です。変えるときは、`Help → Edit Custom VM Options...` に `-DagentController.hub=URL` を足します。

## 制限

- 一覧の行の型はAirの内部のもので、名前を頼りに読んでいます。Airの更新で動かなくなることがあります。読んでいるのは [SessionRow.java](src/main/java/agentcontroller/SessionRow.java) と [GroupSelector.java](src/main/java/agentcontroller/GroupSelector.java) です。
