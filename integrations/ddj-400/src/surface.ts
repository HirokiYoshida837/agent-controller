import { Input, Output } from "@julusian/midi";
import { PAD_COUNT } from "./pads.ts";

/** パッドを光らせ、押されたことを受け取る先 */
export interface Surface {
  /** パッドが押されるたびに、0から始まる番号で呼ぶ */
  onPress(handler: (pad: number) => void): void;
  show(lit: boolean[]): void;
  /** すべて消して終わる */
  close(): void;
}

const DEVICE = "DDJ-400";
/** 左デッキのHOT CUEモードのパッド1。番号は1ずつ増える。光らせるときも、押されたときも同じ */
const PAD_STATUS = 0x97;
const RESEND_MS = 2000;

function findPort(io: Input | Output): number {
  for (let i = 0; i < io.getPortCount(); i++) if (io.getPortName(i).includes(DEVICE)) return i;
  return -1;
}

/** DDJ-400のパッド。機器が見つからないときと、途中で抜けたときは例外を投げる */
export class Ddj400 implements Surface {
  #output = new Output();
  #input = new Input();
  #sent: boolean[] = [];
  #resentAt = 0;

  constructor() {
    const output = findPort(this.#output);
    const input = findPort(this.#input);
    if (output < 0 || input < 0) throw new Error(`${DEVICE} が見つかりません`);
    this.#output.openPort(output);
    this.#input.openPort(input);
  }

  onPress(handler: (pad: number) => void): void {
    this.#input.on("message", (_delta, [status, pad, velocity]) => {
      if (status !== PAD_STATUS || pad === undefined || pad >= PAD_COUNT) return;
      delete this.#sent[pad]; // 押すと機器側で光が変わっても、次で元に戻す
      if (velocity) handler(pad); // 0は離したとき
    });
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
      this.#input.closePort();
    } catch {
      // 機器が抜けていれば、消すものもない
    }
  }
}

/** 機器がなくても試せるように、パッドを文字で表示する。キーの1〜8をパッドの代わりにする */
export class Terminal implements Surface {
  #last = "";

  onPress(handler: (pad: number) => void): void {
    if (process.stdin.isTTY) process.stdin.setRawMode(true); // Enterを待たずに受け取る
    process.stdin.on("data", (data) => {
      for (const key of data.toString()) {
        if (key === "\x03") process.exit(); // 上の設定では、Ctrl+Cも文字として届く
        const pad = Number(key) - 1;
        if (Number.isInteger(pad) && pad >= 0 && pad < PAD_COUNT) handler(pad);
      }
    });
  }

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
