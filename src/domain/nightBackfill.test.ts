import assert from "node:assert/strict";
import test from "node:test";
import { isNightJst, racesToSkip } from "./nightBackfill";

test("夜間は日本時間 21:05〜07:29", () => {
  for (const [at, night] of [["21:04", false], ["21:05", true], ["00:30", true], ["07:29", true], ["07:30", false], ["12:00", false]] as const) {
    assert.equal(isNightJst(new Date(`2026-12-16T${at}:00+09:00`)), night, at);
  }
});

test("埋まらなかったレースは、同じ晩は飛ばし、次の晩にもう 1 回だけ見る", () => {
  const first = { raceId: "a", at: "2026-12-15T23:00:00+09:00" };
  const sameNight = { raceId: "a", at: "2026-12-16T03:00:00+09:00" };
  assert.deepEqual([...racesToSkip([first], new Date("2026-12-16T03:00:00+09:00"))], ["a"]);
  assert.deepEqual([...racesToSkip([first, sameNight], new Date("2026-12-16T23:00:00+09:00"))], []);
  assert.deepEqual([...racesToSkip([first, { raceId: "a", at: "2026-12-16T23:00:00+09:00" }], new Date("2026-12-20T23:00:00+09:00"))], ["a"]);
});
