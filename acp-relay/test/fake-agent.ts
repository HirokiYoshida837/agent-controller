// テスト用のACPエージェント。標準入力が閉じると、終了コード3で終わる
import { createInterface } from "node:readline";

const send = (m: object) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
process.stdout.write("JSONではない行\n");
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s1" } });
  if (m.method === "session/prompt") {
    const content = { type: "text", text: "秘密の本文".repeat(50_000) };
    send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content } } });
    send({ id: m.id, result: { stopReason: "end_turn" } });
  }
}
process.exitCode = 3;
