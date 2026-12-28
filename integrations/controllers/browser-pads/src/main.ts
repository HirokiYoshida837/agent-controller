#!/usr/bin/env node
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, COMMON_USAGE, createProgram, run } from "pad-core";
import { Browser } from "./browser.ts";

const USAGE = `usage: browser-pads [--hub URL] [--port PORT] [--test]

${COMMON_USAGE}
  --port PORT  ページのポート (既定: 4710)`;

const program = createProgram("browser-pads");

function readOptions() {
  try {
    const { values } = parseArgs({ options: { ...COMMON_OPTIONS, port: { type: "string", default: "4710" } } });
    const port = Number(values.port);
    if (URL.canParse(values.hub) && Number.isInteger(port) && port > 0 && port < 65536) return { ...values, port };
  } catch (e) {
    program.fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return program.fail(USAGE, 2);
}

const options = readOptions();
const browser = await Browser.open(options.port).catch((e: Error) => program.fail(`ページを出せません: ${e.message}`, 1));
program.log(`${browser.url} をブラウザで開いてください`);
await run(program, browser, options);
