/**
 * 過去番組に登場した全選手のコース別成績・期別成績を一括取得してDBに保存する。
 *
 * 取得元:
 *   コース別: https://www.boatrace.jp/owpc/pc/data/racersearch/course?toban=XXXX
 *   期別:     https://www.boatrace.jp/owpc/pc/data/racersearch/season?toban=XXXX
 *
 * 期別成績の集計期間は半年ごとにリセットされるため、定期的に再取得が必要。
 *
 * usage:
 *   tsx scripts/bulk-fetch-racer-stats.ts [--dry-run] [--force] [--missing-only] [--limit N] [--night-only]
 *
 *   --missing-only  まだ一度も取れていない選手だけ（取りこぼしの埋め戻し。2026-12-15〜 recovery-nightly が使う）
 *   --limit N       1 回に取る選手の上限（1 人 2 ページ）
 *   --night-only    日本時間 21:05〜07:29 の間だけ取る（範囲外になったら、そこで止める）
 *
 * ページは 1 枚ずつ、1.6 秒以上あけて取る（以前は 1 人の 2 ページを同時に取っていた）。
 */

import { execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import * as cheerio from "cheerio";
import {
  getRacerLastFetchedAt,
  listAllRegistrationNos,
  openDb,
  upsertRacerCourseStats,
  upsertRacerProfile,
} from "../server/db";
import type { RacerCourseStat, RacerProfile } from "../server/db";

const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");
const missingOnly = process.argv.includes("--missing-only");
const nightOnly = process.argv.includes("--night-only");
const limitIndex = process.argv.indexOf("--limit");
const limit = limitIndex >= 0 ? Number(process.argv[limitIndex + 1]) : Number.POSITIVE_INFINITY;
if (!(limit > 0)) throw new Error("--limit は 1 以上の数");

const FETCH_DELAY_MS = 1600;
// --missing-only で失敗した選手の記録。3 回失敗した選手は、毎晩の上限を食いつぶさないよう飛ばす（引退などでページが無い選手）。
const FAILURE_LOG = "data/recovery/racer-failures.jsonl";
const MAX_FAILURES = 3;
function loadFailureCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  if (!missingOnly || !existsSync(FAILURE_LOG)) return counts;
  for (const line of readFileSync(FAILURE_LOG, "utf8").split("\n").filter(Boolean)) {
    const { registrationNo } = JSON.parse(line) as { registrationNo: string };
    counts.set(registrationNo, (counts.get(registrationNo) ?? 0) + 1);
  }
  return counts;
}
function recordFailure(registrationNo: string, error: string) {
  if (!missingOnly) return;
  mkdirSync("data/recovery", { recursive: true });
  appendFileSync(FAILURE_LOG, JSON.stringify({ registrationNo, error, at: new Date().toISOString() }) + "\n");
}
const RACER_STATS_TTL_DAYS = 7;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** 日本時間 21:05〜07:29（レースの無い時間。CLAUDE.md 3 章の夜間） */
export function isNightJst(now = new Date()): boolean {
  const jst = new Date(now.getTime() + 9 * 3600_000);
  const minute = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  return minute >= 21 * 60 + 5 || minute < 7 * 60 + 30;
}

function isStale(fetchedAt: string | null, ttlDays: number): boolean {
  if (fetchedAt == null) return true;
  if (missingOnly) return false;
  return Date.now() - new Date(fetchedAt).getTime() > ttlDays * 86400_000;
}

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": "BoatPon/0.1 personal low-frequency fetch" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

function parsePercent(text: string): number | null {
  const v = Number(text.replace(/[^\d.]/g, ""));
  return Number.isFinite(v) && v > 0 ? v : null;
}

function parseNum(text: string): number | null {
  const v = Number(text.replace(/[^\d.]/g, ""));
  return Number.isFinite(v) ? v : null;
}

/** racersearch/course ページからコース別成績を取得 */
function parseCourseHtml(html: string): RacerCourseStat[] {
  const $ = cheerio.load(html);
  const byCourse = new Map<number, Partial<RacerCourseStat>>();

  $("table").each((_i, table) => {
    const $table = $(table);
    const header = $table.find("th, thead").first().text().trim();

    const rows = $table.find("tbody tr, tr").toArray();
    for (const tr of rows) {
      const cells = $(tr).find("td, th").toArray().map((el) => $(el).text().trim());
      if (cells.length < 2) continue;
      const courseVal = Number(cells[0]);
      if (!Number.isInteger(courseVal) || courseVal < 1 || courseVal > 6) continue;

      if (!byCourse.has(courseVal)) byCourse.set(courseVal, { course: courseVal, races: 0, wins: 0, winRate: null, entryRate: null, top3Rate: null, avgSt: null, startOrder: null });
      const stat = byCourse.get(courseVal)!;
      const val = cells[1];

      if (header.includes("進入率")) {
        stat.entryRate = parsePercent(val);
      } else if (header.includes("3連対率")) {
        stat.top3Rate = parsePercent(val);
      } else if (header.includes("平均スタート")) {
        stat.avgSt = parseNum(val);
      } else if (header.includes("スタート順")) {
        stat.startOrder = parseNum(val);
      }
    }
  });

  return [...byCourse.values()].map((s) => ({
    course: s.course!,
    races: s.races ?? 0,
    wins: s.wins ?? 0,
    winRate: s.winRate ?? null,
    entryRate: s.entryRate ?? null,
    top3Rate: s.top3Rate ?? null,
    avgSt: s.avgSt ?? null,
    startOrder: s.startOrder ?? null,
  })).sort((a, b) => a.course - b.course);
}

/** racersearch/season ページから期別成績を取得 */
function parseSeasonHtml(html: string): RacerProfile {
  const $ = cheerio.load(html);
  let flyingCount: number | null = null;
  let lateStartCount: number | null = null;
  let top3Rate: number | null = null;
  let avgSt: number | null = null;
  let abilityIndex: number | null = null;

  $("table tr").each((_i, tr) => {
    const cells = $(tr).find("td, th").toArray().map((el) => $(el).text().trim());
    for (let ci = 0; ci < cells.length - 1; ci++) {
      const label = cells[ci];
      const val = cells[ci + 1];
      if (label.includes("3連対率")) top3Rate = parsePercent(val);
      if (label.includes("平均スタート")) avgSt = parseNum(val);
      if (label.includes("フライング")) flyingCount = parseNum(val.replace(/回.*/, ""));
      if (label.includes("出遅れ")) lateStartCount = parseNum(val.replace(/回.*/, ""));
      if (label.includes("能力指数")) abilityIndex = parseNum(val);
    }
  });

  return { flyingCount, lateStartCount, top3Rate, avgSt, abilityIndex };
}

const db = openDb();
try {
  const allRacers = listAllRegistrationNos(db);
  const failureCounts = loadFailureCounts();
  const needsFetch = (registrationNo: string) =>
    (failureCounts.get(registrationNo) ?? 0) < MAX_FAILURES &&
    (force || isStale(getRacerLastFetchedAt(db, registrationNo), RACER_STATS_TTL_DAYS));
  const pendingAtStart = allRacers.filter(({ registrationNo }) => needsFetch(registrationNo)).length;
  console.log(`対象選手: ${allRacers.length}人・取る必要がある ${pendingAtStart}人${missingOnly ? "（一度も取れていない選手だけ）" : ""}・今回の上限 ${Number.isFinite(limit) ? limit : "なし"}`);
  if (nightOnly && !isNightJst()) {
    console.log("夜間（21:05〜07:29）ではないので取らない");
    process.exit(0);
  }

  if (dryRun) {
    for (const { registrationNo, racerName } of allRacers) {
      const fetchedAt = getRacerLastFetchedAt(db, registrationNo);
      if (force || isStale(fetchedAt, RACER_STATS_TTL_DAYS)) {
        console.log(`[dry-run] ${registrationNo} ${racerName}`);
      }
    }
    process.exit(0);
  }

  let fetched = 0;
  let skipped = 0;
  let failed = 0;

  for (const { registrationNo, racerName } of allRacers) {
    if (fetched + failed >= limit) break;
    if (nightOnly && !isNightJst()) {
      console.log("夜間の終わり（07:30）になったので止める");
      break;
    }
    if (!needsFetch(registrationNo)) {
      skipped += 1;
      continue;
    }

    const courseUrl = `https://www.boatrace.jp/owpc/pc/data/racersearch/course?toban=${registrationNo}`;
    const seasonUrl = `https://www.boatrace.jp/owpc/pc/data/racersearch/season?toban=${registrationNo}`;

    try {
      await sleep(FETCH_DELAY_MS);
      const courseHtml = await fetchHtml(courseUrl);
      await sleep(FETCH_DELAY_MS);
      const seasonHtml = await fetchHtml(seasonUrl);

      const courseStats = parseCourseHtml(courseHtml);
      const profile = parseSeasonHtml(seasonHtml);
      const fetchedAt = new Date().toISOString();

      if (courseStats.length > 0) {
        upsertRacerCourseStats(db, registrationNo, courseStats, fetchedAt);
      }
      upsertRacerProfile(db, registrationNo, profile, fetchedAt);

      fetched += 1;
      if (fetched % 50 === 0 || fetched <= 5) {
        const sample = courseStats[0];
        console.log(`[${fetched}/${allRacers.length - skipped}] ${registrationNo} ${racerName} ST=${sample?.avgSt} F=${profile.flyingCount}`);
      }
    } catch (err) {
      console.error(`error: ${registrationNo} ${racerName}`, err instanceof Error ? err.message : err);
      recordFailure(registrationNo, err instanceof Error ? err.message : String(err));
      failed += 1;
      await sleep(FETCH_DELAY_MS * 2);
    }
  }

  const summary = `fetched=${fetched} skipped=${skipped} failed=${failed} remaining=${Math.max(0, pendingAtStart - fetched)}`;
  console.log(`完了: ${summary}${failureCounts.size ? `・${MAX_FAILURES} 回失敗して飛ばした選手 ${[...failureCounts.values()].filter((n) => n >= MAX_FAILURES).length}人` : ""}`);
  if (!nightOnly) try {
    execSync(`osascript -e 'display notification "${summary}" with title "boat-pon バルク取得完了" sound name "Glass"'`);
  } catch {
    // 通知失敗は無視（CI環境など）
  }
} finally {
  db.close();
}
