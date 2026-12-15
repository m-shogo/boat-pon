import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  MAX_EMPTY_ATTEMPTS,
  MAX_FAILED_ATTEMPTS,
  acquireProcessLock,
  findBackfillNeeds,
  recordBackfillAttempt,
} from "../../scripts/lib/beforeInfoBackfill";

const NOW = "2026-12-15T12:00:00.000Z"; // 21:00 JST

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
CREATE TABLE official_programs (race_id TEXT, date TEXT, venue TEXT, race_no INTEGER, close_at TEXT);
CREATE TABLE exhibition_data (race_id TEXT, course INTEGER, exhibition_time REAL);
CREATE TABLE race_weather (race_id TEXT);
CREATE TABLE race_equipment (race_id TEXT);
CREATE TABLE start_exhibition_order (race_id TEXT);
CREATE TABLE race_wind_direction (race_id TEXT);
INSERT INTO official_programs VALUES
  ('2026-12-15-桐生-01', '2026-12-15', '桐生', 1, '15:00'),
  ('2026-12-14-桐生-01', '2026-12-14', '桐生', 1, '15:00'),
  ('2026-12-15-桐生-12', '2026-12-15', '桐生', 12, '20:55');
`);
  return db;
}

function fillAll(db: DatabaseSync, raceId: string) {
  for (let course = 1; course <= 6; course += 1) db.prepare("INSERT INTO exhibition_data VALUES (?, ?, 6.8)").run(raceId, course);
  for (const table of ["race_weather", "race_equipment", "start_exhibition_order", "race_wind_direction"]) db.prepare(`INSERT INTO ${table} VALUES (?)`).run(raceId);
}

test("findBackfillNeeds: 締切を 10 分以上過ぎて欠けているレースだけを、新しい日から順に返す", () => {
  const db = setup();
  const { needs, givenUp } = findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW });
  // 20:55 締切のレースは 21:00 の時点で 5 分しか過ぎていないので外れる
  assert.deepEqual(needs.map((n) => n.raceId), ["2026-12-15-桐生-01", "2026-12-14-桐生-01"]);
  assert.equal(givenUp, 0);
});

test("findBackfillNeeds: そろっているレースは外す", () => {
  const db = setup();
  fillAll(db, "2026-12-15-桐生-01");
  const { needs } = findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW });
  assert.deepEqual(needs.map((n) => n.raceId), ["2026-12-14-桐生-01"]);
});

test("recordBackfillAttempt: 何も書けなかったのが上限に達したら諦め、--include-given-up なら戻す", () => {
  const db = setup();
  const raceId = "2026-12-15-桐生-01";
  for (let i = 0; i < MAX_EMPTY_ATTEMPTS - 1; i += 1) recordBackfillAttempt(db, raceId, "empty", NOW);
  assert.equal(findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW }).needs.length, 2);
  recordBackfillAttempt(db, raceId, "empty", NOW);
  const after = findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW });
  assert.deepEqual(after.needs.map((n) => n.raceId), ["2026-12-14-桐生-01"]);
  assert.equal(after.givenUp, 1);
  assert.equal(findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW, includeGivenUp: true }).needs.length, 2);
});

test("recordBackfillAttempt: 何か書けたら数え直す", () => {
  const db = setup();
  const raceId = "2026-12-15-桐生-01";
  for (let i = 0; i < MAX_EMPTY_ATTEMPTS - 1; i += 1) recordBackfillAttempt(db, raceId, "empty", NOW);
  recordBackfillAttempt(db, raceId, "wrote", NOW);
  for (let i = 0; i < MAX_EMPTY_ATTEMPTS - 1; i += 1) recordBackfillAttempt(db, raceId, "empty", NOW);
  assert.equal(findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW }).givenUp, 0);
});

test("recordBackfillAttempt: 取得の失敗は別に数え、上限は多め", () => {
  const db = setup();
  const raceId = "2026-12-15-桐生-01";
  for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i += 1) recordBackfillAttempt(db, raceId, "failed", NOW);
  assert.equal(findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW }).givenUp, 0);
  recordBackfillAttempt(db, raceId, "failed", NOW);
  assert.equal(findBackfillNeeds(db, { from: "2026-07-01", to: "2026-12-15", nowIso: NOW }).givenUp, 1);
});

test("acquireProcessLock: 生きている別のプロセスが持っていれば null、死んだ pid の残骸なら取り直す", () => {
  const dir = mkdtempSync(join(tmpdir(), "bf-lock-"));
  const path = join(dir, "backfill.lock");
  const release = acquireProcessLock(path);
  assert.ok(release);
  assert.ok(existsSync(path));
  release();
  assert.equal(existsSync(path), false);

  writeFileSync(path, String(process.ppid));
  assert.equal(acquireProcessLock(path), null);

  writeFileSync(path, "999999999");
  const again = acquireProcessLock(path);
  assert.ok(again);
  again();
});
