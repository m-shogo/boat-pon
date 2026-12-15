import assert from "node:assert/strict";
import test from "node:test";
import { fitLogistic, judgeShadow, oddsBandIndex, predictProbability, shadowFeatures, shrinkByBand, type ShadowFrozen, type ShadowProgramBoat } from "./shadowV2";

const boats: ShadowProgramBoat[] = [
  { course: 1, className: "A1", nationalWinRate: 7.0, motorTop2Rate: 40 },
  { course: 2, className: "B1", nationalWinRate: 5.0, motorTop2Rate: 30 },
  { course: 3, className: "A2", nationalWinRate: 6.0, motorTop2Rate: 30 },
  { course: 4, className: "B1", nationalWinRate: 4.5, motorTop2Rate: 30 },
  { course: 5, className: "A2", nationalWinRate: 5.5, motorTop2Rate: 30 },
  { course: 6, className: "B2", nationalWinRate: 3.0, motorTop2Rate: 20 },
];

test("shadowFeatures: 番組表とオッズから材料を作る", () => {
  const f = shadowFeatures("1-2-3", 7.5, boats)!;
  assert.ok(Math.abs(f[0] - Math.log(0.1 / 0.9)) < 1e-12);
  assert.deepEqual(f.slice(1), [1, 0, 1, 1, 1.5, -0.5, 0.5, 10, 1]);
  assert.equal(shadowFeatures("1-3-2", 7.5, boats)![9], 0);
});

test("shadowFeatures: 艇が欠ける・勝率が無い・オッズが 1 以下なら null", () => {
  assert.equal(shadowFeatures("1-2-3", 7.5, boats.slice(0, 5)), null);
  assert.equal(shadowFeatures("1-2-3", 7.5, boats.map((b) => (b.course === 4 ? { ...b, nationalWinRate: null } : b))), null);
  assert.equal(shadowFeatures("1-2-3", 1, boats), null);
});

test("oddsBandIndex: 右端を含む帯", () => {
  assert.equal(oddsBandIndex(5), 0);
  assert.equal(oddsBandIndex(5.1), 1);
  assert.equal(oddsBandIndex(80), 4);
  assert.equal(oddsBandIndex(500), 5);
});

test("shrinkByBand: 帯ごとの中央値、当たりが無い帯は 1", () => {
  const s = shrinkByBand([{ odds: 4, payoutYen: 400 }, { odds: 30, payoutYen: 1800 }, { odds: 25, payoutYen: 2000 }, { odds: 20.5, payoutYen: 1230 }]);
  assert.equal(s[0], 1);
  assert.equal(s[1], 1);
  assert.ok(Math.abs(s[3] - 0.6) < 1e-12);
});

test("fitLogistic: 罰則なしで既知の係数をほぼ戻す", () => {
  let seed = 1;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rows: number[][] = [];
  const hits: number[] = [];
  for (let i = 0; i < 4000; i += 1) {
    const x = rand() * 4 - 2;
    rows.push([x]);
    hits.push(rand() < 1 / (1 + Math.exp(-(-1 + 1.5 * x))) ? 1 : 0);
  }
  const beta = fitLogistic(rows, hits, 0);
  assert.ok(Math.abs(beta[0] + 1) < 0.15, `切片 ${beta[0]}`);
  assert.ok(Math.abs(beta[1] - 1.5) < 0.15, `傾き ${beta[1]}`);
  assert.ok(Math.abs(predictProbability(beta, [0]) - 1 / (1 + Math.exp(1))) < 0.05);
});

test("judgeShadow: 割り引いた期待値が基準を超えたときだけ買う", () => {
  const frozen: ShadowFrozen = {
    name: "test", fittedOn: { from: "", to: "", rows: 0, hits: 0 }, featureNames: [],
    // 市場の確率そのまま（logit の係数 1、ほかは 0）
    coefficients: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    shrinkByBand: [1, 0.9, 0.8, 0.7, 0.6, 0.5],
    betRule: { minAdjustedExpectedValue: 0.7, stakeYen: 100 },
  };
  const j = judgeShadow(frozen, "1-2-3", 7.5, boats)!;
  assert.ok(Math.abs(j.probability - 0.1) < 1e-12);
  assert.equal(j.shrink, 0.9);
  assert.ok(Math.abs(j.adjustedExpectedValue - 0.675) < 1e-12);
  assert.equal(j.bet, false);
  assert.equal(judgeShadow(frozen, "1-2-3", 4, boats)!.bet, true);
});
