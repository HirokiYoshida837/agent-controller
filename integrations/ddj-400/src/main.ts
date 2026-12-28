#!/usr/bin/env node
import { parseArgs } from "node:util";
import { requestOpen, subscribe } from "./hub.ts";
import { isLit } from "./lights.ts";
import { Pads } from "./pads.ts";
import { Ddj400, PAD_COUNT, Terminal, type Surface } from "./surface.ts";

const RECONNECT_MS = 2000;
const FRAME_MS = 50;
const USAGE = `usage: ddj-400 [--hub URL] [--terminal] [--test]

  --hub URL    status-hubのstream (既定: http://127.0.0.1:4700/status/stream)
  --terminal   DDJ-400の代わりに、パッドを文字で表示する
  --test       status-hubにつながず、パッド1から順にすべての光り方を見せる`;

const log = (text: string) => console.error(`ddj-400: ${text}`);
function fail(text: string, code: number): never {
  log(text);
  process.exit(code);
}

function readOptions(): { hub: string; terminal: boolean; test: boolean } {
  try {
    const { values } = parseArgs({
      options: {
        hub: { type: "string", default: "http://127.0.0.1:4700/status/stream" },
        terminal: { type: "boolean", default: false },
        test: { type: "boolean", default: false },
      },
    });
    if (URL.canParse(values.hub)) return values;
  } catch (e) {
    fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return fail(USAGE, 2);
}

function openSurface(terminal: boolean): Surface {
  try {
    return terminal ? new Terminal() : new Ddj400();
  } catch (e) {
    return fail(`${(e as Error).message}。接続を確かめ、rekordboxを終了してください`, 1);
  }
}

const options = readOptions();
const surface = openSurface(options.terminal);
process.on("exit", () => surface.close());
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit());

const pads = new Pads(PAD_COUNT);
let connected = options.test;
setInterval(() => {
  const now = Date.now();
  try {
    // つながっていない間は、古い状態を見せないように消す
    surface.show(pads.states().map((state) => connected && isLit(state, now)));
  } catch (e) {
    fail((e as Error).message, 1);
  }
}, FRAME_MS);

surface.onPress((pad) => {
  const session = pads.sessionAt(pad);
  if (options.test) log(`パッド${pad + 1}が押されました`);
  else if (session && connected)
    requestOpen(options.hub, session).catch((e) => log(`開くよう頼めませんでした: ${(e as Error).message}`));
});

if (options.test) {
  const states = ["running", "needs_input", "done", "error", "idle"] as const;
  states.forEach((state, i) => {
    pads.update({ agent: "test", sessionId: String(i), cwd: null, state, at: new Date().toISOString() });
    log(`パッド${i + 1}: ${state}`);
  });
  log("Ctrl+Cで終わります");
}

let warned = false;
while (!options.test) {
  try {
    for await (const message of subscribe(options.hub)) {
      if (message.type === "snapshot") {
        pads.reset(message.data.sessions);
        connected = true;
        warned = false;
        log("status-hubにつながりました");
      } else if (message.type === "status") pads.update(message.data);
      else pads.updateInfo(message.data);
    }
    throw new Error("切断されました");
  } catch (e) {
    if (!warned) log(`status-hubにつながっていません。つなぎ直します: ${(e as Error).message}`);
    warned = true;
    connected = false;
  }
  await new Promise((r) => setTimeout(r, RECONNECT_MS));
}
