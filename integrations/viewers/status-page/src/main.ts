#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createStatusPage } from "./server.ts";

const USAGE = `usage: status-page [--hub URL] [--port PORT]

  --hub URL    status-hubのstream (既定: http://127.0.0.1:4700/status/stream)
  --port PORT  ページのポート (既定: 4711)`;

function fail(message: string, code: number): never {
  console.error(`status-page: ${message}`);
  process.exit(code);
}

function readOptions(): { hub: string; port: number } {
  try {
    const { values } = parseArgs({
      options: {
        hub: { type: "string", default: "http://127.0.0.1:4700/status/stream" },
        port: { type: "string", default: "4711" },
      },
    });
    const port = Number(values.port);
    if (URL.canParse(values.hub) && Number.isInteger(port) && port > 0 && port < 65536) return { hub: values.hub, port };
  } catch (e) {
    fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return fail(USAGE, 2);
}

const { hub, port } = readOptions();
const server = createStatusPage(hub);
server.on("error", (e) => fail(`起動できません: ${e.message}`, 1));
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port} をブラウザで開いてください`));
