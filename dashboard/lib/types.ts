/**
 * ダッシュボードが読む JSON の形（データの「契約」）。
 *
 * 書き出す側（ルートの scripts/export-dashboard-data.ts）と、読む側（この Next.js アプリ）が同じ型を使う。
 * 形を変えるときは schemaVersion を上げ、両方を同じコミットで直す。
 *
 * 入れるのは「仮想の財布（paper）」と「並走記録の集計」だけ。実際のお金・.env・あなたの予想（my-picks）は入れない。
 */

export type DashboardData = {
  schemaVersion: 1;
  /** sample = 架空の数字（公開デモ用）。export = 本番 DB から書き出した実データ。 */
  source: "sample" | "export";
  generatedAt: string;
  /** どの日まで数えたか（JST の YYYY-MM-DD）。 */
  asOf: string;
  wallets: WalletSeries[];
  /** 締切前に通知できた BUY の通算（行動できた分）。 */
  buyLedger: LedgerSummary;
  /** 並走記録「新方式 v2」。まだ答え合わせのファイルが無ければ null。 */
  shadowV2: ShadowV2Summary | null;
};

/** 仮想の財布 1 代分（1万円から、締切前に届いた BUY を毎回 100 円）。 */
export type WalletSeries = {
  generation: number;
  name: string;
  note: string;
  from: string;
  /** 引退した代の最後の日。現役は null。 */
  to: string | null;
  retired: boolean;
  startYen: number;
  stakeYen: number;
  balanceYen: number;
  peakYen: number;
  troughYen: number;
  bets: number;
  hits: number;
  returns: number;
  pending: number;
  /** 日ごとの資産（その日の終わり時点）。 */
  points: Array<{ date: string; balanceYen: number }>;
};

export type LedgerSummary = {
  buys: number;
  settled: number;
  hits: number;
  /** 公式の確定払戻での回収率（1.0 = 100%）。精算済みが 0 件なら null。 */
  officialRoi: number | null;
  byMonth: Array<{ month: string; buys: number; settled: number; hits: number; officialRoi: number | null }>;
};

export type ShadowTotals = { picks: number; hits: number; stakeYen: number; payoutYen: number; roi: number | null };

export type ShadowV2Summary = {
  from: string;
  to: string;
  judgedRaces: number;
  /** 判定に必要な「買い」の件数（事前登録で 300 件）。 */
  targetPicks: number;
  /** 回収率の 95% の幅の下端が超えるべき線（事前登録で 0.86）。 */
  thresholdRoi: number;
  all: ShadowTotals;
  byMonth: Array<{ month: string } & ShadowTotals>;
  /** 新しい順の直近の「買い」。 */
  recentPicks: Array<{
    date: string;
    selection: string;
    odds: number;
    probability: number;
    adjustedExpectedValue: number;
    status: "hit" | "miss";
    payoutYen: number | null;
  }>;
};
