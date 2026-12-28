#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";

const root = import.meta.dirname;
const out = join(root, "dist", "agent-controller-plugin.jar");

function fail(message: string): never {
  console.error(`build: ${message}`);
  process.exit(1);
}

/** フォルダの中身を、圧縮なしのZIPにする。jarはZIPなので、これで足りる */
function zip(files: { name: string; data: Buffer }[]): Buffer {
  const bodies: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const path = Buffer.from(name);
    // 本体の見出しと索引で、同じ並びになる部分(版、フラグ、方式、日時、CRC、大きさ、名前の長さ)
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2); // 名前はUTF-8
    common.writeUInt16LE(0x0021, 8); // 1980-01-01。作るたびに中身が変わらないようにする
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    bodies.push(Buffer.from("PK\x03\x04"), common, path, data);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, rest, path);
    offset += 30 + path.length + data.length;
  }
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(Buffer.concat(index).length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...bodies, ...index, Buffer.from("PK\x05\x06"), end]);
}

const idea = process.argv[2] ?? fail('IntelliJのフォルダを渡してください。例: node build.ts "C:/Program Files/JetBrains/IntelliJ IDEA"');
const javac = join(idea, "jbr", "bin", process.platform === "win32" ? "javac.exe" : "javac");
if (!existsSync(javac)) fail(`javacがありません: ${javac}`);

const classes = mkdtempSync(join(tmpdir(), "agent-controller-plugin-"));
try {
  const sources = globSync("src/**/*.java", { cwd: root }).map((file) => join(root, file));
  const options = ["-encoding", "UTF-8", "-proc:none", "-Xlint:deprecation,unchecked,removal", "-cp", join(idea, "lib", "*"), "-d", classes];
  const { status, error } = spawnSync(javac, [...options, ...sources], { stdio: "inherit" });
  if (status !== 0) fail(error?.message ?? "コンパイルできませんでした");

  const collect = (dir: string, pattern: string) =>
    globSync(pattern, { cwd: dir }).sort().map((file) => ({ name: file.replaceAll("\\", "/"), data: readFileSync(join(dir, file)) }));
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(out, zip([...collect(join(root, "resources"), "**/*.xml"), ...collect(classes, "**/*.class")]));
  console.log(out);
} finally {
  rmSync(classes, { recursive: true, force: true });
}
