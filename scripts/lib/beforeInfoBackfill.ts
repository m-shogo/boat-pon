/**
 * 直前情報の補完（scripts/backfill-beforeinfo.ts）の、対象選びと「取れなかった回数」の記録（2026-12-15〜。用途: 精度・監査）。
 *
 * 公式のページに最後までデータが出ないレース（欠場で展示が 5 艇・無風で風向きが無い・中止など）は、何度取っても書けない。
 * 以前は毎晩取り直していて、新しい日から順に 1 晩 600 ページの枠を食い、古い日の取りこぼしが埋まらなかった。
 * そこで、ページは取れたのに何も書けなかった回数（empty_count）と、取得に失敗した回数（fail_count）をレースごとに数え、
 * 一定回数を超えたレースは対象から外す（--include-given-up で外さずに取り直せる）。何か 1 つでも書けたら数え直す。
 */
import type { DatabaseSync } from "node:sqlite";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/** ページは取れたのに何も書けなかったのが、この回数に達したら諦める（daily-notify と recovery-nightly で 1 晩に 2 回見ることがあるので、2〜3 晩）。 */
export const MAX_EMPTY_ATTEMPTS = 3;
/** 取得に失敗した（HTTP エラー・タイムアウト）のが、この回数に達したら諦める。回線の不調でも諦めないよう多めにする。 */
export const MAX_FAILED_ATTEMPTS = 10;

export type BackfillNeed = {
  raceId: string; date: string; venue: string; raceNo: number;
  exhibition: boolean; weather: boolean; equipment: boolean; start: boolean; wind: boolean;
};

export type AttemptStatus = "wrote" | "empty" | "failed";

export function ensureAttemptsTable(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS beforeinfo_backfill_attempts (
  race_id TEXT PRIMARY KEY,
  empty_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL,
  last_attempt_at TEXT NOT NULL
);`);
}

/**
 * 締切を 10 分以上過ぎて、まだ何か欠けているレースを、新しい日から順に返す。
 * includeGivenUp が false なら、諦めたレース（empty_count / fail_count が上限に達したもの）は外し、その数を givenUp に返す。
 * nowIso は試験のため（既定は今）。
 */
export function findBackfillNeeds(
  db: DatabaseSync,
  opts: { from: string; to: string; includeGivenUp?: boolean; nowIso?: string },
): { needs: BackfillNeed[]; givenUp: number } {
  ensureAttemptsTable(db);
  const rows = db.prepare(`
SELECT p.race_id, p.date, p.venue, p.race_no,
  (SELECT COUNT(*) FROM exhibition_data e WHERE e.race_id = p.race_id AND e.exhibition_time > 0) ex,
  EXISTS (SELECT 1 FROM race_weather w WHERE w.race_id = p.race_id) has_weather,
  EXISTS (SELECT 1 FROM race_equipment q WHERE q.race_id = p.race_id) has_equipment,
  EXISTS (SELECT 1 FROM start_exhibition_order s WHERE s.race_id = p.race_id) has_start,
  EXISTS (SELECT 1 FROM race_wind_direction d WHERE d.race_id = p.race_id) has_wind,
  COALESCE(a.empty_count, 0) empty_count,
  COALESCE(a.fail_count, 0) fail_count
FROM official_programs p
LEFT JOIN beforeinfo_backfill_attempts a ON a.race_id = p.race_id
WHERE p.date >= ? AND p.date <= ? AND julianday(p.date || ' ' || p.close_at, '-9 hours') < julianday(?, '-10 minutes')
ORDER BY p.date DESC, p.close_at DESC`).all(opts.from, opts.to, opts.nowIso ?? new Date().toISOString()) as Array<{
    race_id: string; date: string; venue: string; race_no: number;
    ex: number; has_weather: number; has_equipment: number; has_start: number; has_wind: number;
    empty_count: number; fail_count: number;
  }>;
  let givenUp = 0;
  const needs: BackfillNeed[] = [];
  for (const r of rows) {
    const need: BackfillNeed = {
      raceId: r.race_id, date: r.date, venue: r.venue, raceNo: Number(r.race_no),
      exhibition: r.ex < 6, weather: !r.has_weather, equipment: !r.has_equipment, start: !r.has_start, wind: !r.has_wind,
    };
    if (!(need.exhibition || need.weather || need.equipment || need.start || need.wind)) continue;
    if (!opts.includeGivenUp && (r.empty_count >= MAX_EMPTY_ATTEMPTS || r.fail_count >= MAX_FAILED_ATTEMPTS)) { givenUp += 1; continue; }
    needs.push(need);
  }
  return { needs, givenUp };
}

/** 1 レース分の結果を記録する。何か書けたら数え直す（残りの欠けは別の項目なので、また 0 から数える）。 */
export function recordBackfillAttempt(db: DatabaseSync, raceId: string, status: AttemptStatus, at: string): void {
  ensureAttemptsTable(db);
  db.prepare(`
INSERT INTO beforeinfo_backfill_attempts (race_id, empty_count, fail_count, last_status, last_attempt_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(race_id) DO UPDATE SET
  empty_count = CASE excluded.last_status WHEN 'wrote' THEN 0 WHEN 'empty' THEN empty_count + 1 ELSE empty_count END,
  fail_count = CASE excluded.last_status WHEN 'wrote' THEN 0 WHEN 'failed' THEN fail_count + 1 ELSE fail_count END,
  last_status = excluded.last_status,
  last_attempt_at = excluded.last_attempt_at
`).run(raceId, status === "empty" ? 1 : 0, status === "failed" ? 1 : 0, status, at);
}

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/**
 * 同じ補完が 2 つ同時に動かないようにする（夜の daily-notify と、起動時の beforeinfo-backfill-boot が重なるとき）。
 * ロックファイルに自分の pid を書く。電源が落ちて残ったロックは、その pid が動いていなければ取り直す。
 * 取れたら解放する関数を、取れなければ null を返す。
 */
export function acquireProcessLock(path: string): (() => void) | null {
  mkdirSync(dirname(path), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const pid = Number(readFileSync(path, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && isAlive(pid)) return null;
      rmSync(path, { force: true });
    }
  }
  return null;
}
