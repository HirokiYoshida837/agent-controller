#!/usr/bin/env node
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, COMMON_USAGE, createProgram, run, type Surface } from "pad-core";
import { Ddj400, Terminal } from "./surface.ts";

const USAGE = `usage: ddj-400-connector [--hub URL] [--terminal] [--test]

${COMMON_USAGE}
  --terminal   DDJ-400の代わりに、パッドを文字で表示する`;

const program = createProgram("ddj-400-connector");

function readOptions() {
  try {
    const { values } = parseArgs({ options: { ...COMMON_OPTIONS, terminal: { type: "boolean", default: false } } });
    if (URL.canParse(values.hub)) return values;
  } catch (e) {
    program.fail(`${(e as Error).message}\n${USAGE}`, 2);
  }
  return program.fail(USAGE, 2);
}

function openSurface(terminal: boolean): Surface {
  try {
    return terminal ? new Terminal() : new Ddj400();
  } catch (e) {
    return program.fail(`${(e as Error).message}。接続を確かめ、rekordboxを終了してください`, 1);
  }
}

const options = readOptions();
await run(program, openSurface(options.terminal), options);
