// テスト用のair-ide。open では、頼まれたものを <ファイル>.opened に書く。1つ目の引数のファイルを一覧として返し、--watch ではファイルが変わるたびに1行出す
import { readFileSync, statSync, writeFileSync } from "node:fs";

const [path, ...args] = process.argv.slice(2);
const text = readFileSync(path!, "utf8");
if (text === "refuse") process.exit(3);
if (args[1] === "open") writeFileSync(`${path}.opened`, args[2]!);
else if (!args.includes("--watch")) process.stdout.write(text);
else {
  let seen = statSync(path!).mtimeMs;
  console.log("最初の一覧");
  setInterval(() => {
    const now = statSync(path!, { throwIfNoEntry: false })?.mtimeMs;
    if (now === undefined) process.exit(0); // 片付けが済んだ
    if (now !== seen) console.log("changed");
    seen = now;
  }, 10);
}
