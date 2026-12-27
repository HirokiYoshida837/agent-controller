import { spawn } from "node:child_process";
import { constants } from "node:os";
import type { AgentConfig } from "./config.ts";
import type { AcpRecord } from "./pipeline/interfaces.ts";
import { createTap } from "./tap.ts";

/**
 * エージェントを起動し、標準入出力をそのまま中継する。
 * 通ったメッセージのコピーを onRecord に渡し、エージェントの終了コードを返す。
 * onRecord は例外を投げてはいけない。
 */
export function relay(agent: AgentConfig, onRecord: (record: AcpRecord) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(agent.command, agent.args, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
    child.on("error", reject);

    process.stdin.on("data", createTap("client", onRecord));
    process.stdin.pipe(child.stdin);
    child.stdout.on("data", createTap("agent", onRecord));
    child.stdout.pipe(process.stdout);

    child.stdin.on("error", () => {}); // エージェントが先に終わった場合。close で処理する
    process.stdout.on("error", () => child.kill()); // クライアントがいなくなった場合
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));

    child.on("close", (code, signal) => {
      const exitCode = code ?? 128 + (signal ? constants.signals[signal] : 0);
      // 最後の出力がクライアントに渡るのを待つ
      process.stdout.write("", () => resolve(exitCode));
    });
  });
}
