import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { migrate } from "../../server/db";
import { compareWithPrevious, parseBeforeinfoLines, readBeforeinfoLines, restoresExactly, type BeforeinfoLine } from "./beforeinfoExport";

function sample() {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const at = "2026-12-15T05:11:42.137Z";
  for (const id of ["20261215-児島-10", "20261216-児島-01"]) {
    for (let c = 1; c <= 6; c += 1) db.prepare("INSERT INTO exhibition_data (race_id, course, exhibition_time, start_timing, fetched_at) VALUES (?, ?, ?, ?, ?)").run(id, c, 6.6 + c / 100, null, at);
    db.prepare("INSERT INTO race_wind_direction (race_id, wind_code, venue_direction_code, first_fetched_at, fetched_at) VALUES (?, 7, 3, ?, ?)").run(id, at, at);
  }
  return db;
}

test("その日の行だけを読み、書き出しから全部の列を戻せる", () => {
  const db = sample();
  const lines = readBeforeinfoLines(db, "2026-12-15");
  assert.equal(lines.length, 7);
  const parsed = parseBeforeinfoLines(`${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  assert.equal(restoresExactly(db, parsed, lines, "2026-12-15"), true);
  assert.equal(restoresExactly(db, parsed.slice(1), lines, "2026-12-15"), false);
});

test("行が消えた・後の時刻で上書きされたときは、前の書き出しを残す", () => {
  const lines = readBeforeinfoLines(sample(), "2026-12-15");
  const changed = (fetched_at: string): BeforeinfoLine[] => lines.map((l, i) => (i === 0 ? { ...l, row: { ...l.row, fetched_at } } : l));
  assert.equal(compareWithPrevious(lines, [...lines].reverse()), "same");
  assert.equal(compareWithPrevious(lines.slice(1), lines), "replace");
  assert.equal(compareWithPrevious(lines, lines.slice(1)), "missing");
  assert.equal(compareWithPrevious(lines, changed("2026-12-16T00:00:00.000Z")), "later");
});
