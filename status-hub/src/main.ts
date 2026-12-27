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
const server = createHub(({ at, agent, sessionId, state }) => {
  console.log(`${new Date(at).toLocaleTimeString()}  ${agent}  ${sessionId.slice(0, 8)}  ${state}`);
});
server.on("error", (e) => fail(`起動できません: ${e.message}`, 1));
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/status で待ち受けています`));
