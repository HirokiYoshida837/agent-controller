import type { OpenRequest } from "agent-controller-core";
import { setTimeout as sleep } from "node:timers/promises";

const RECONNECT_MS = 2000;
/** status-hubは15秒ごとにpingを送る。これだけ何も届かなければ切れたとみなす */
const SILENCE_MS = 40_000;

/**
 * status-hubにつなぎ、「このセッションを開いて」という頼みを受け取る。signal で止めるまで続ける。
 * つながらないときは黙ってつなぎ直す。status-hubに送れないことは、状態を送る側が知らせている。
 */
export async function receiveOpenRequests(
  streamUrl: string,
  onRequest: (request: OpenRequest) => void,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    await readStream(streamUrl, onRequest, signal).catch(() => {});
    await sleep(RECONNECT_MS, undefined, { signal, ref: false }).catch(() => {});
  }
}

async function readStream(url: string, onRequest: (request: OpenRequest) => void, signal: AbortSignal): Promise<void> {
  const silence = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => silence.abort(), SILENCE_MS).unref();
  };
  try {
    heard();
    const response = await fetch(url, { signal: AbortSignal.any([signal, silence.signal]) });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    let buffer = "";
    for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
      heard();
      const frames = (buffer + text).split("\n\n");
      buffer = frames.pop()!;
      for (const frame of frames) {
        const data = /^event: open\ndata: (.*)$/.exec(frame)?.[1];
        if (data !== undefined) onRequest(JSON.parse(data));
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
