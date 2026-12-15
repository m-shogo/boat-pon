/**
 * 直前情報の取りこぼしを、締切の後に公式の直前情報のページから埋める（2026-11-20〜。用途: 精度・監査）。
 * 新しい種類の取得ではない（auto-exhibition と同じページ）。締切を過ぎたレースだけ・新しい日から順に・1.5 秒以上あけて・1 回 --limit ページまで。
 *
 * 締切前に取れた記録は上書きしない（「行動できた記録」と取得率の数え方を壊さないため）:
 * - 展示タイムが 6 艇そろっていないレースだけ exhibition_data を書く（source_type = official_backfill、fetched_at は今。締切後の取得として数えられる）
 * - 水面気象・整備は、行が無いときだけ書く
 * - スタート展示の並び・風向きは、行が無いときだけ書く（first_fetched_at は今。締切前に分かっていたかは first_fetched_at と締切で分かる）
 * - 何度取っても書けないレース（欠場で 5 艇・無風・中止など）は、3 回書けなかったら諦める（scripts/lib/beforeInfoBackfill.ts。2026-12-15〜）
 * - 2 つ同時には動かない（夜の daily-notify と起動時の beforeinfo-backfill-boot が重なったら、後から来た方は何もしない）
 * - 続けて 10 回失敗したら止める（公式サイトや回線の不調のときに取り続けない）
 * 使い方: npx tsx scripts/backfill-beforeinfo.ts [--from 2026-07-01] [--to YYYY-MM-DD] [--limit 300] [--night-only] [--dry-run] [--include-given-up]
 *   --night-only: 日本時間 21:05〜07:29 の間だけ取る（07:30 になったら、そこで止める）
 */
import { openDb, upsertExhibitionData, upsertRaceEquipment, upsertRaceWeather, upsertRaceWindDirection, upsertStartExhibitionOrder } from "../server/db";
import { parseBeforeInfoHtml } from "../src/domain/beforeInfoParser";
import { isNightJst } from "../src/domain/nightBackfill";
import { venueCodes } from "./fetch-official-odds";
import { acquireProcessLock, findBackfillNeeds, recordBackfillAttempt } from "./lib/beforeInfoBackfill";
import { todayJst } from "./lib/marketCaptures";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const FROM = arg("--from", "2026-07-01"), TO = arg("--to", todayJst()), LIMIT = Number(arg("--limit", "300"));
const DRY = args.includes("--dry-run");
const NIGHT_ONLY = args.includes("--night-only");
const MAX_CONSECUTIVE_FAILURES = 10;
const INCLUDE_GIVEN_UP = args.includes("--include-given-up");
const INTERVAL_MS = 1_500;
const LOCK_PATH = "data/locks/backfill-beforeinfo.lock";
const log = (m: string) => console.log(`[${new Date().toISOString()}] backfill-beforeinfo: ${m}`);

// 試し（--dry-run）は数えるだけなのでロックは取らない（recovery-nightly が残りを数えるのに使う）。
const releaseLock = DRY ? () => {} : acquireProcessLock(LOCK_PATH);
if (!releaseLock) {
  log("別の補完が動いているので何もしない");
  process.exit(0);
}
process.on("exit", releaseLock);
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

const db = openDb();
const { needs, givenUp } = findBackfillNeeds(db, { from: FROM, to: TO, includeGivenUp: INCLUDE_GIVEN_UP });
log(`${FROM}〜${TO}: 埋める必要があるレース ${needs.length}（展示 ${needs.filter((n) => n.exhibition).length}・並び ${needs.filter((n) => n.start).length}・風向き ${needs.filter((n) => n.wind).length}）・諦めたレース ${givenUp}。今回は最大 ${LIMIT}${DRY ? "（試し・書かない）" : ""}`);
let tried = 0, consecutiveFailures = 0;
const counts = { fetched: 0, empty: 0, failed: 0, exhibition: 0, weather: 0, equipment: 0, start: 0, wind: 0 };
for (const need of needs.slice(0, DRY ? 0 : LIMIT)) {
  if (NIGHT_ONLY && !isNightJst()) { log("夜間の終わり（07:30）なので止める"); break; }
  if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) { log(`続けて ${consecutiveFailures} 回失敗したので止める`); process.exitCode = 1; break; }
  tried += 1;
  const jcd = venueCodes[need.venue];
  if (!jcd) { counts.failed += 1; recordBackfillAttempt(db, need.raceId, "failed", new Date().toISOString()); continue; }
  const url = `https://www.boatrace.jp/owpc/pc/race/beforeinfo?rno=${need.raceNo}&jcd=${jcd}&hd=${need.date.replaceAll("-", "")}`;
  try {
    const res = await fetch(url, { headers: { "user-agent": "BoatPon/0.1 personal low-frequency fetch" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseBeforeInfoHtml(await res.text());
    counts.fetched += 1;
    consecutiveFailures = 0;
    const at = new Date().toISOString();
    let wrote = false;
    if (need.exhibition && parsed.exhibition.filter((e) => e.exhibitionTime != null && e.exhibitionTime > 0).length === 6) { upsertExhibitionData(db, need.raceId, parsed.exhibition, at, "official_backfill"); counts.exhibition += 1; wrote = true; }
    if (need.weather && parsed.weather) { upsertRaceWeather(db, need.raceId, parsed.weather, at, "official_backfill"); counts.weather += 1; wrote = true; }
    if (need.equipment && parsed.equipment.length === 6) { upsertRaceEquipment(db, need.raceId, parsed.equipment, at, "official_backfill"); counts.equipment += 1; wrote = true; }
    if (need.start && parsed.startExhibition.length > 0) { upsertStartExhibitionOrder(db, need.raceId, parsed.startExhibition, at); counts.start += 1; wrote = true; }
    if (need.wind && parsed.windDirection?.windCode != null) { upsertRaceWindDirection(db, need.raceId, parsed.windDirection, at); counts.wind += 1; wrote = true; }
    if (!wrote) counts.empty += 1;
    recordBackfillAttempt(db, need.raceId, wrote ? "wrote" : "empty", at);
  } catch (error) {
    counts.failed += 1;
    consecutiveFailures += 1;
    log(`取れない ${need.raceId}: ${(error as Error).message}`);
    recordBackfillAttempt(db, need.raceId, "failed", new Date().toISOString());
  }
  await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
}
log(`done: ページ ${counts.fetched}・何も書けない ${counts.empty}・失敗 ${counts.failed}／書いた 展示 ${counts.exhibition}・水面気象 ${counts.weather}・整備 ${counts.equipment}・並び ${counts.start}・風向き ${counts.wind}／残り ${Math.max(0, needs.length - (tried - counts.failed))}`);
