import assert from "node:assert/strict";
import test from "node:test";
import { computeWallets, type Wallet } from "./bankroll";
import { buildDashboardData, toShadowV2Summary, toWalletSeries, type ShadowV2Report } from "./dashboardExport";

const wallets: Wallet[] = [
  { generation: 1, from: "2026-10-01", startYen: 10_000, stakeYen: 100, note: "first" },
  { generation: 2, from: "2026-10-04", startYen: 10_000, stakeYen: 100, note: "second" },
];
const bet = (date: string, hit: boolean | null, payoutYen: number | null = null) => ({ order: `${date} 12:00`, date, hit, payoutYen });

test("財布の折れ線: 代の始まりから最後の日まで毎日 1 点。BUY の無い日は前の日の資産のまま", () => {
  const [first, second] = computeWallets([bet("2026-10-01", false), bet("2026-10-03", true, 500), bet("2026-10-05", false)], "2026-10-06", wallets);
  const s1 = toWalletSeries(first, "2026-10-06");
  assert.deepEqual(s1.points, [
    { date: "2026-10-01", balanceYen: 9_900 },
    { date: "2026-10-02", balanceYen: 9_900 },
    { date: "2026-10-03", balanceYen: 10_300 },
  ]);
  assert.equal(s1.retired, true);
  assert.equal(s1.name, "初代");
  const s2 = toWalletSeries(second, "2026-10-06");
  assert.equal(s2.to, null);
  assert.deepEqual(s2.points.map((p) => p.date), ["2026-10-04", "2026-10-05", "2026-10-06"]);
  assert.deepEqual(s2.points.map((p) => p.balanceYen), [10_000, 9_900, 9_900]);
});

const report: ShadowV2Report = {
  from: "2026-12-15",
  to: "2026-12-17",
  judgedRaces: 500,
  all: { picks: 3, hits: 1, stakeYen: 300, payoutYen: 2_000, roi: 2_000 / 300 },
  byMonth: [{ month: "2026-12", picks: 3, hits: 1, stakeYen: 300, payoutYen: 2_000, roi: 2_000 / 300 }],
  picks: [
    { raceId: "2026121501-01", date: "2026-12-15", selection: "1-2-3", odds: 20, probability: 0.06, adjustedExpectedValue: 1.1, status: "miss", payoutYen: null },
    { raceId: "2026121702-05", date: "2026-12-17", selection: "1-3-2", odds: 30, probability: 0.05, adjustedExpectedValue: 1.2, status: "hit", payoutYen: 2_000 },
    { raceId: "2026121602-05", date: "2026-12-16", selection: "1-2-4", odds: 25, probability: 0.05, adjustedExpectedValue: 1.05, status: "miss", payoutYen: null },
  ],
};

test("並走記録: 直近の買いは新しい順で、レースの ID は出さない。判定の決まり（300 件・0.86）を添える", () => {
  const s = toShadowV2Summary(report, 2);
  assert.deepEqual(s.recentPicks.map((p) => p.date), ["2026-12-17", "2026-12-16"]);
  assert.equal("raceId" in s.recentPicks[0], false);
  assert.equal(s.targetPicks, 300);
  assert.equal(s.thresholdRoi, 0.86);
});

test("ダッシュボードの JSON: 答え合わせのファイルが無ければ shadowV2 は null", () => {
  const data = buildDashboardData({
    generatedAt: "2026-12-18T00:00:00.000Z",
    today: "2026-10-06",
    wallets: computeWallets([], "2026-10-06", wallets),
    notifiedLedger: { buys: 0, settled: 0, hits: 0, misses: 0, officialRoi: null, byMonth: [] },
    shadowReport: null,
  });
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.source, "export");
  assert.equal(data.shadowV2, null);
  assert.equal(data.wallets.length, 2);
});
