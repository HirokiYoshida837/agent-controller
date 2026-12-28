import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { HttpExporter } from "../src/exporters/http.ts";
import { ResendExporter } from "../src/exporters/resend.ts";

test("届いた順に1件ずつ送り、失敗したものは知らせて次に進む", async (t) => {
  const received: number[] = [];
  let active = 0;
  const server = createServer(async (req, res) => {
    assert.equal(++active, 1);
    let body = "";
    for await (const chunk of req) body += chunk;
    const { n } = JSON.parse(body);
    received.push(n);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    res.writeHead(n === 2 ? 500 : 200).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());

  const errors: string[] = [];
  const exporter = new HttpExporter(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, (e) => errors.push(e.message));
  for (const n of [1, 2, 3]) exporter.export({ n });
  await exporter.close();
  exporter.export({ n: 4 });
  await exporter.close();
  assert.deepEqual(received, [1, 2, 3, 4]);
  assert.deepEqual(errors, ["HTTP 500"]);
});

test("セッションごとに最後のものを出し直し、終わったものは出し直さない", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const out: string[] = [];
  const inner = { export: (e: { sessionId: string; state: string }) => void out.push(`${e.sessionId} ${e.state}`), close: async () => {} };
  const exporter = new ResendExporter(inner, 1000);
  for (const [sessionId, state] of [["a", "running"], ["b", "running"], ["a", "done"], ["b", "ended"]] as const)
    exporter.export({ sessionId, state });
  out.length = 0;
  t.mock.timers.tick(2000);
  assert.deepEqual(out, ["a done", "a done"]);
  await exporter.close();
  t.mock.timers.tick(2000);
  assert.equal(out.length, 2);
});
