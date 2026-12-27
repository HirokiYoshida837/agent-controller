import assert from "node:assert/strict";
import { test } from "node:test";
import type { AcpRecord, Exporter, Processor } from "../src/pipeline/interfaces.ts";
import { createPipeline } from "../src/pipeline/pipeline.ts";
import { SummaryProcessor } from "../src/processors/summary.ts";

const record = (message: unknown): AcpRecord => ({ at: "t", from: "agent", message });
const echo: Processor<unknown> = { process: (r) => [r.message] };

function memory() {
  const values: unknown[] = [];
  const exporter: Exporter<unknown> = { export: (v) => void values.push(v), close: async () => {} };
  return { values, exporter };
}

test("processorが返したものを、順番どおりすべてexporterに渡す", () => {
  const { values, exporter } = memory();
  const split: Processor<unknown> = { process: (r) => r.message as unknown[] };
  const pipeline = createPipeline(split, exporter, assert.fail);
  for (const m of [[1, 2], [], [3]]) pipeline.accept(record(m));
  assert.deepEqual(values, [1, 2, 3]);
});

test("processorやexporterの失敗は外に出さず、次のレコードも処理する", async () => {
  const { values, exporter } = memory();
  const errors: string[] = [];
  const flaky: Exporter<unknown> = {
    export(v) {
      if (v === "bad") throw new Error("export");
      exporter.export(v);
    },
    close: () => Promise.reject(new Error("close")),
  };
  const pipeline = createPipeline(echo, flaky, (e) => errors.push(e.message));
  pipeline.accept(record("bad"));
  pipeline.accept(record("good"));
  await pipeline.close();
  assert.deepEqual(values, ["good"]);
  assert.deepEqual(errors, ["export", "close"]);
});

test("exporterが終わらなくても、closeは戻る", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const errors: string[] = [];
  const stuck: Exporter<unknown> = { export() {}, close: () => new Promise(() => {}) };
  const closing = createPipeline(echo, stuck, (e) => errors.push(e.message)).close();
  t.mock.timers.tick(2000);
  await closing;
  assert.equal(errors.length, 1);
});

test("SummaryProcessorは、オブジェクトでないメッセージを捨てる", () => {
  const summary = new SummaryProcessor("main");
  for (const m of [null, 1, "text"]) assert.deepEqual(summary.process(record(m)), []);
  assert.equal(summary.process(record({ method: "session/update" }))[0]?.type, "notification");
});
