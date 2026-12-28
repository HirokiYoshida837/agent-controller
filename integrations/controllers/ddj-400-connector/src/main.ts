#!/usr/bin/env node
import { parseArgs } from "node:util";
import { requestOpen, requestSelectGroup, subscribe } from "./hub.ts";
import { isLit } from "./lights.ts";
import { PAD_COUNT, Pads } from "./pads.ts";
import { Ddj400, Terminal, type Surface } from "./surface.ts";

const RECONNECT_MS = 2000;
const FRAME_MS = 50;
/** --test で、パッド1から順に見せるもの */
const TEST_STATES = ["running", "needs_input", "done", "error", "idle"] as const;
const USAGE = `usage: ddj-400-connector [--hub URL] [--terminal] [--test]

  --hub URL    status-hubのstream (既定: http://127.0.0.1:4700/status/stream)
  --terminal   DDJ-400の代わりに、パッドを文字で表示する
  --test       status-hubにつながず、パッド1から順にすべての光り方を見せる`;

const log = (text: string) => console.error(`ddj-400-connector: ${text}`);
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

const pads = new Pads();
let connected = false;
setInterval(() => {
  const now = Date.now();
  try {
    // つながっていない間は、古い状態を見せないように消す
    const states = options.test ? TEST_STATES : connected ? pads.states() : [];
    surface.show(Array.from({ length: PAD_COUNT }, (_, pad) => isLit(states[pad] ?? null, now)));
  } catch (e) {
    fail((e as Error).message, 1);
  }
}, FRAME_MS);

surface.onPress((pad) => {
  if (options.test) return log(`パッド${pad + 1}が押されました`);
  const result = connected ? pads.press(pad) : null;
  if (!result) return;
  if ("selected" in result) {
    const { id, name } = result.selected;
    log(`グループ: ${name}`);
    if (id === null) return; // Airの一覧に、対応する行がない
    requestSelectGroup(options.hub, { groupId: id }).catch((e) =>
      log(`グループを選ぶよう頼めませんでした: ${(e as Error).message}`),
    );
  } else requestOpen(options.hub, result.open).catch((e) => log(`開くよう頼めませんでした: ${(e as Error).message}`));
});

if (options.test) {
  TEST_STATES.forEach((state, i) => log(`パッド${i + 1}: ${state}`));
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
