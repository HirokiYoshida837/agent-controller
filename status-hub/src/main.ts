#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createHub } from "./server.ts";

const USAGE = "usage: status-hub [--port PORT]  (既定: 4700)";

function fail(message: string, code: number): never {
  console.error(`status-hub: ${message}`);
  process.exit(code);
}

function readPort(): number {
  try {
    const { values } = parseArgs({ options: { port: { type: "string", default: "4700" } } });
    const port = Number(values.port);
    if (Number.isInteger(port) && port > 0 && port < 65536) return port;
  } catch (e) {
    fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return fail(USAGE, 2);
}

const port = readPort();
const print = (e: { at: string; agent: string; sessionId: string }, text: string) =>
  console.log(`${new Date(e.at).toLocaleTimeString()}  ${e.agent}  ${e.sessionId.slice(0, 8)}  ${text}`);
const server = createHub(
  (e) => print(e, e.state),
  (e) => print(e, [e.unread ? "未読" : "既読", e.title, e.group && `[${e.group.name}]`].filter(Boolean).join("  ")),
  (r) => print({ ...r, at: new Date().toISOString() }, "開く頼み"),
  ({ groupId }) => console.log(`${new Date().toLocaleTimeString()}  グループを選ぶ頼み  ${groupId.slice(0, 8)}`),
);
server.on("error", (e) => fail(`起動できません: ${e.message}`, 1));
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/status で待ち受けています`));
