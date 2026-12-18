/**
 * 成績ダッシュボード（dashboard/、Next.js）に渡す JSON を組み立てる（用途: 精度・監査の可視化。読み取りだけ）。
 * DB を読む部分は scripts/export-dashboard-data.ts。ここは DB に触らない純粋な関数だけにして、テストで確かめる。
 *
 * 入れるのは仮想の財布（paper）と並走記録の集計だけ。購入の推奨ではない。
 */
import type { DashboardData, LedgerSummary, ShadowV2Summary, WalletSeries } from "../../dashboard/lib/types";
import type { BuyLedgerSummary } from "./accuracyScorecard";
import { walletName, type Bankroll } from "./bankroll";

/** 事前登録（docs/reviews/2026-12-15-shadow-v2-preregistration.md）の判定の決まり。 */
export const SHADOW_V2_TARGET_PICKS = 300;
export const SHADOW_V2_THRESHOLD_ROI = 0.86;

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 財布 1 代を、日ごとの資産の折れ線にする。現役の代は today まで。 */
export function toWalletSeries(bankroll: Bankroll, today: string): WalletSeries {
  const { wallet } = bankroll;
  const last = bankroll.to ?? today;
  const points: WalletSeries["points"] = [];
  for (let date = wallet.from; date <= last; date = nextDay(date)) points.push({ date, balanceYen: bankroll.balanceAt(date) });
  return {
    generation: wallet.generation,
    name: walletName(wallet.generation),
    note: wallet.note,
    from: wallet.from,
    to: bankroll.to,
    retired: bankroll.retired,
    startYen: wallet.startYen,
    stakeYen: wallet.stakeYen,
    balanceYen: bankroll.balanceYen,
    peakYen: bankroll.peakYen,
    troughYen: bankroll.troughYen,
    bets: bankroll.bets,
    hits: bankroll.hits,
    returns: bankroll.returns,
    pending: bankroll.pending,
    points,
  };
}

export function toLedgerSummary(ledger: BuyLedgerSummary): LedgerSummary {
  return { buys: ledger.buys, settled: ledger.settled, hits: ledger.hits, officialRoi: ledger.officialRoi, byMonth: ledger.byMonth };
}

/** scripts/review-20261215-shadow-v2.ts --apply が書く JSON（shadow-v2-latest.json）のうち、使う部分。 */
export type ShadowV2Report = {
  from: string;
  to: string;
  judgedRaces: number;
  all: ShadowV2Summary["all"];
  byMonth: ShadowV2Summary["byMonth"];
  picks: Array<{ raceId: string; date: string; selection: string; odds: number; probability: number; adjustedExpectedValue: number; status: string; payoutYen: number | null }>;
};

/** 並走記録の答え合わせを、画面に出す形にする。レースの ID（場・レース番号）は出さない。 */
export function toShadowV2Summary(report: ShadowV2Report, recentCount = 20): ShadowV2Summary {
  const recentPicks = report.picks
    .filter((p) => p.status === "hit" || p.status === "miss")
    .slice()
    .sort((a, b) => (a.date === b.date ? b.raceId.localeCompare(a.raceId) : b.date.localeCompare(a.date)))
    .slice(0, recentCount)
    .map((p) => ({
      date: p.date,
      selection: p.selection,
      odds: p.odds,
      probability: p.probability,
      adjustedExpectedValue: p.adjustedExpectedValue,
      status: p.status as "hit" | "miss",
      payoutYen: p.payoutYen,
    }));
  return {
    from: report.from,
    to: report.to,
    judgedRaces: report.judgedRaces,
    targetPicks: SHADOW_V2_TARGET_PICKS,
    thresholdRoi: SHADOW_V2_THRESHOLD_ROI,
    all: report.all,
    byMonth: report.byMonth,
    recentPicks,
  };
}

export function buildDashboardData(input: {
  generatedAt: string;
  today: string;
  wallets: Bankroll[];
  notifiedLedger: BuyLedgerSummary;
  shadowReport: ShadowV2Report | null;
}): DashboardData {
  return {
    schemaVersion: 1,
    source: "export",
    generatedAt: input.generatedAt,
    asOf: input.today,
    wallets: input.wallets.map((b) => toWalletSeries(b, input.today)),
    buyLedger: toLedgerSummary(input.notifiedLedger),
    shadowV2: input.shadowReport ? toShadowV2Summary(input.shadowReport) : null,
  };
}
