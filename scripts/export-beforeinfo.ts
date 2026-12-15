/**
 * 直前情報（展示・天候・整備・スタート展示の並び・風向き）を、1日1ファイルに書き出す（DB は読み取り専用。公式サイトへの取得はしない）。
 *
 * 締切前に取れた記録は、後から取り直せない。書き出しに入っていなかったため、2026-11-29 までの分を失った（2026-12-15 に判明。ユーザーの承認で追加）。
 *
 * 出力: data/exports/beforeinfo/YYYY/YYYY-MM-DD.jsonl.gz（1行 = {"table": テーブル名, "row": 行}。取得時刻と source_type も入る）
 * 複製: .env の BOAT_PON_EXPORT_MIRROR_DIR があれば、その下の beforeinfo/ にも置く。
 * 書く前に毎回、空の DB へ戻して全部の列が同じかを確かめる。行が消えた・後の時刻で上書きされた日は、前の書き出しを残す。
 * 当日分は、収集が終わった後（21:10 以降）だけ書く。
 *
 * 使い方: npx tsx scripts/export-beforeinfo.ts [--from YYYY-MM-DD] [--to YYYY-MM-DD]（既定は今日だけ）
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import { compareWithPrevious, parseBeforeinfoLines, readBeforeinfoLines, restoresExactly } from "../src/domain/beforeinfoExport";
import { loadEnvFiles } from "../src/domain/envFile";
import { addDays, todayJst } from "./lib/marketCaptures";

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const FROM = arg("--from") ?? todayJst();
const TO = arg("--to") ?? todayJst();
for (const d of [FROM, TO]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`invalid date: ${d}`);
const ROOT = "data/exports/beforeinfo";
loadEnvFiles([".env"]);
const MIRROR = process.env.BOAT_PON_EXPORT_MIRROR_DIR?.trim() || null;
const jstNow = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

const read = (gz: Buffer) => parseBeforeinfoLines(gunzipSync(gz).toString("utf8"));
function writeVerified(path: string, content: Buffer, check: (written: Buffer) => boolean): boolean {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, content);
    if (!check(readFileSync(tmp))) return false;
    renameSync(tmp, path);
    return true;
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}

const db = new DatabaseSync(process.env.BOAT_PON_DB_URI ?? "data/boat.sqlite", { readOnly: true });
let written = 0, same = 0, kept = 0, empty = 0, notYet = 0, mirrored = 0, failed = 0, rowCount = 0;
try {
  for (let date = FROM; date <= TO; date = addDays(date, 1)) {
    if (date > todayJst() || (date === todayJst() && jstNow < "21:10")) { notYet += 1; continue; }
    try {
      const relative = join(date.slice(0, 4), `${date}.jsonl.gz`);
      const path = join(ROOT, relative);
      const lines = readBeforeinfoLines(db, date);
      if (!lines.length && !existsSync(path)) { empty += 1; continue; }
      const state = existsSync(path) ? compareWithPrevious(read(readFileSync(path)), lines) : "replace";
      if (state === "missing") {
        failed += 1;
        console.error(`export-beforeinfo: ${date} は前の書き出しにあった行が DB に無い。前の書き出しを残す`);
      } else if (state === "later") {
        kept += 1;
        console.log(`export-beforeinfo: ${date} は取得時刻が前の書き出しより遅い行がある。先に取れた記録を残す`);
      } else if (state === "same") {
        same += 1;
      } else {
        const content = gzipSync(`${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
        if (!writeVerified(path, content, (gz) => restoresExactly(db, read(gz), lines, date))) throw new Error("書き出しから DB に戻せない（書き出さなかった）");
        written += 1;
        rowCount += lines.length;
      }
      if (MIRROR) {
        const target = join(MIRROR, "beforeinfo", relative);
        const local = readFileSync(path);
        if (!existsSync(target) || !readFileSync(target).equals(local)) {
          if (!writeVerified(target, local, (copy) => copy.equals(local))) throw new Error("複製が一致しない");
          mirrored += 1;
        }
      }
    } catch (err) {
      failed += 1;
      console.error(`export-beforeinfo: ${date} ${err instanceof Error ? err.message : String(err)}`);
    }
  }
} finally {
  db.close();
}
console.log(`export-beforeinfo done: ${FROM}..${TO} written=${written} rows=${rowCount} same=${same} kept=${kept} empty=${empty} notYet=${notYet} failed=${failed} mirrored=${mirrored}${MIRROR ? "" : " (mirror: 未設定)"}`);
if (failed > 0) process.exitCode = 1;
