import { requestOpen, requestSelectGroup, subscribe } from "./hub.ts";
import { isLit } from "./lights.ts";
import { PAD_COUNT, Pads } from "./pads.ts";
import type { Surface } from "./surface.ts";

const RECONNECT_MS = 2000;
const FRAME_MS = 50;
/** --test で、パッド1から順に見せるもの */
const TEST_STATES = ["running", "needs_input", "done", "error", "idle"] as const;

/** どのコントローラーにもある引数。parseArgs の options に混ぜて使う */
export const COMMON_OPTIONS = {
  hub: { type: "string", default: "http://127.0.0.1:4700/status/stream" },
  test: { type: "boolean", default: false },
} as const;
export const COMMON_USAGE = `  --hub URL    status-hubのstream (既定: ${COMMON_OPTIONS.hub.default})
  --test       status-hubにつながず、パッド1から順にすべての光り方を見せる`;

export type Program = { log(text: string): void; fail(text: string, code: number): never };

/** 名前を付けて標準エラーに出す */
export function createProgram(name: string): Program {
  const log = (text: string) => console.error(`${name}: ${text}`);
  return {
    log,
    fail(text, code) {
      log(text);
      process.exit(code);
    },
  };
}

/** status-hubの状態でパッドを光らせ、押されたら頼みを送る。終了するまで続ける */
export async function run(
  { log, fail }: Program,
  surface: Surface,
  { hub, test }: { hub: string; test: boolean },
): Promise<void> {
  process.on("exit", () => surface.close());
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit());

  const pads = new Pads();
  let connected = false;
  setInterval(() => {
    const now = Date.now();
    try {
      // つながっていない間は、古い状態を見せないように消す
      const states = test ? TEST_STATES : connected ? pads.states() : [];
      surface.show(Array.from({ length: PAD_COUNT }, (_, pad) => isLit(states[pad] ?? null, now)));
    } catch (e) {
      fail((e as Error).message, 1);
    }
  }, FRAME_MS);

  surface.onPress((pad) => {
    if (test) return log(`パッド${pad + 1}が押されました`);
    const result = connected ? pads.press(pad) : null;
    if (!result) return;
    if ("selected" in result) {
      const { id, name } = result.selected;
      log(`グループ: ${name}`);
      if (id === null) return; // Airの一覧に、対応する行がない
      requestSelectGroup(hub, { groupId: id }).catch((e) =>
        log(`グループを選ぶよう頼めませんでした: ${(e as Error).message}`),
      );
    } else requestOpen(hub, result.open).catch((e) => log(`開くよう頼めませんでした: ${(e as Error).message}`));
  });

  if (test) {
    TEST_STATES.forEach((state, i) => log(`パッド${i + 1}: ${state}`));
    log("Ctrl+Cで終わります");
  }

  let warned = false;
  while (!test) {
    try {
      for await (const message of subscribe(hub)) {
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
}
