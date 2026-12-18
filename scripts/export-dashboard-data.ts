/**
 * 成績ダッシュボード（dashboard/）に渡す JSON を書き出す（読み取りだけ。用途: 精度・監査の可視化）。
 *
 *   npx tsx scripts/export-dashboard-data.ts                       # dashboard/data/dashboard.json に書く
 *   npx tsx scripts/export-dashboard-data.ts --output /tmp/d.json  # 書く先を変える
 *
 * 読むもの: DB（mode=ro）の判定・通知・結果と、毎晩の daily-notify が書く data/reports/second-track/shadow-v2-latest.json。
 * 書き出した dashboard.json は Git に入れない（dashboard/.gitignore）。公開デモは dashboard/data/sample.json（架空の数字）を使う。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildDashboardData, type ShadowV2Report } from "../src/domain/dashboardExport";
import { loadBuyLedgers } from "./lib/buyLedger";
import { todayJst } from "./lib/marketCaptures";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const OUTPUT = arg("--output", "dashboard/data/dashboard.json");
const SHADOW = arg("--shadow", "data/reports/second-track/shadow-v2-latest.json");

const db = new DatabaseSync(process.env.BOAT_PON_DB_URI ?? "file:data/boat.sqlite?mode=ro", { readOnly: true });
const today = todayJst();
const ledgers = loadBuyLedgers(db, today);

let shadowReport: ShadowV2Report | null = null;
if (existsSync(SHADOW)) {
  try { shadowReport = JSON.parse(readFileSync(SHADOW, "utf8")) as ShadowV2Report; } catch { console.warn(`${SHADOW} を読めなかったので、並走記録は空にします`); }
}

const data = buildDashboardData({ generatedAt: new Date().toISOString(), today, wallets: ledgers.wallets, notifiedLedger: ledgers.notifiedTotal, shadowReport });
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `${JSON.stringify(data, null, 2)}\n`);
console.log(JSON.stringify({ output: OUTPUT, asOf: today, wallets: data.wallets.length, shadowPicks: data.shadowV2?.all.picks ?? null }));
