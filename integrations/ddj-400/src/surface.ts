import { Output } from "@julusian/midi";

/** パッドを光らせる先 */
export interface Surface {
  show(lit: boolean[]): void;
  /** すべて消して終わる */
  close(): void;
}

const DEVICE = "DDJ-400";
export const PAD_COUNT = 8;
/** 左デッキのHOT CUEモードのパッド1。番号は1ずつ増える */
const PAD_STATUS = 0x97;
const RESEND_MS = 2000;

function findPort(output: Output): number {
  for (let i = 0; i < output.getPortCount(); i++) if (output.getPortName(i).includes(DEVICE)) return i;
  return -1;
}

/** DDJ-400のパッド。機器が見つからないときと、途中で抜けたときは例外を投げる */
export class Ddj400 implements Surface {
  #output = new Output();
  #sent: boolean[] = [];
  #resentAt = 0;

  constructor() {
    const port = findPort(this.#output);
    if (port < 0) throw new Error(`${DEVICE} が見つかりません`);
    this.#output.openPort(port);
  }

  show(lit: boolean[]): void {
    // モードの切り替えなどで機器側が消すことがあるので、ときどき全部送り直す
    if (Date.now() - this.#resentAt >= RESEND_MS) {
      if (findPort(this.#output) < 0) throw new Error(`${DEVICE} との接続が切れました`);
      this.#sent = [];
      this.#resentAt = Date.now();
    }
    lit.forEach((on, pad) => {
      if (this.#sent[pad] === on) return;
      this.#output.sendMessage([PAD_STATUS, pad, on ? 127 : 0]);
      this.#sent[pad] = on;
    });
  }

  close(): void {
    try {
      for (let pad = 0; pad < PAD_COUNT; pad++) this.#output.sendMessage([PAD_STATUS, pad, 0]);
      this.#output.closePort();
    } catch {
      // 機器が抜けていれば、消すものもない
    }
  }
}

/** 機器がなくても試せるように、パッドを文字で表示する */
export class Terminal implements Surface {
  #last = "";

  show(lit: boolean[]): void {
    const text = lit.map((on) => (on ? "●" : "・")).join(" ");
    if (text === this.#last) return;
    this.#last = text;
    process.stdout.write(process.stdout.isTTY ? `\r${text} ` : `${text}\n`);
  }

  close(): void {
    process.stdout.write("\n");
  }
}
