import assert from "node:assert/strict";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createHub } from "../../../../status-hub/src/server.ts";
import { createStatusPage } from "../src/server.ts";

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("ページを出し、status-hubの一覧と変化を流す。hubが止まれば終わる", async (t) => {
  const hub = createHub(() => {});
  const hubUrl = await listen(t, hub);
  const url = await listen(t, createStatusPage(`${hubUrl}/status/stream`));
  assert.match(await (await fetch(url)).text(), /セッションの状態/);

  const response = await fetch(`${url}/stream`);
  assert.match(response.headers.get("content-type")!, /^text\/event-stream/);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await reader.read()).value, 'event: snapshot\ndata: {"sessions":[]}\n\n');
  const event = { agent: "claude", sessionId: "a", cwd: "C:/日本語", state: "running", at: "2026-12-28T00:00:00.000Z" };
  await fetch(`${hubUrl}/status`, { method: "POST", body: JSON.stringify(event) });
  assert.equal((await reader.read()).value, `event: status\ndata: ${JSON.stringify(event)}\n\n`);

  hub.close();
  assert.equal((await reader.read()).done, true);
  assert.equal((await fetch(`${url}/stream`)).status, 502);
});

test("ほかのサイトからの要求を断る", async (t) => {
  const url = await listen(t, createStatusPage("http://127.0.0.1:1/status/stream"));
  assert.equal((await fetch(`${url}/stream`, { headers: { origin: "https://example.com" } })).status, 403);
  const status = await new Promise((r) =>
    request(url, { headers: { host: "example.com" } }, (res) => r(res.resume().statusCode)).end());
  assert.equal(status, 403);
});
