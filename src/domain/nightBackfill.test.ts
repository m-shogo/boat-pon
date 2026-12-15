import assert from "node:assert/strict";
import test from "node:test";
import { isNightJst } from "./nightBackfill";

test("夜間は日本時間 21:05〜07:29", () => {
  for (const [at, night] of [["21:04", false], ["21:05", true], ["00:30", true], ["07:29", true], ["07:30", false], ["12:00", false]] as const) {
    assert.equal(isNightJst(new Date(`2026-12-16T${at}:00+09:00`)), night, at);
  }
});
