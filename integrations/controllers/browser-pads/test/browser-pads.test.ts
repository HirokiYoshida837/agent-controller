import assert from "node:assert/strict";
import { request } from "node:http";
import { test } from "node:test";
import { Browser } from "../src/browser.ts";

test("ブラウザのページに光を流し、押されたパッドを受け取る。ほかのサイトからは断る", async (t) => {
  const browser = await Browser.open(0);
  t.after(() => browser.close());
  const pressed: number[] = [];
  browser.onPress((pad) => pressed.push(pad));
  const { url } = browser;
  assert.match(await (await fetch(url)).text(), /browser-pads/);

  const reader = (await fetch(`${url}/lights`)).body!.pipeThrough(new TextDecoderStream()).getReader();
  const lights = (...on: number[]) => `data: ${JSON.stringify(Array.from({ length: 8 }, (_, i) => on.includes(i)))}\n\n`;
  assert.equal((await reader.read()).value, lights());
  browser.show(Array.from({ length: 8 }, (_, i) => i === 2));
  assert.equal((await reader.read()).value, lights(2));

  const press = async (body: string, origin = url) =>
    (await fetch(`${url}/press`, { method: "POST", body, headers: { origin } })).status;
  assert.equal(await press("7"), 204);
  for (const bad of ["8", "-1", "1.5", '"1"', "", "{"]) assert.equal(await press(bad), 400);
  assert.equal(await press("1", "https://example.com"), 403);
  const status = await new Promise((r) =>
    request(`${url}/lights`, { headers: { host: "example.com" } }, (res) => r(res.resume().statusCode)).end());
  assert.equal(status, 403);
  assert.deepEqual(pressed, [7]);
  await assert.rejects(Browser.open(Number(new URL(url).port))); // 使われているポート
});
