/**
 * 並走記録「新方式 v2」の式づくりと答え合わせ（読み取りだけ。用途: 精度・監査）。
 * 事前登録: docs/reviews/2026-12-15-shadow-v2-preregistration.md。判定のしかたは src/domain/shadowV2.ts。
 *
 * 材料は「行動できた記録」だけ: decision_history の paper-live の行（締切 5 分前で固定された買い目と判定時のオッズ）と番組表。
 * 当たり外れは src/domain/buySettlement.ts の settleTrifectaBuy（通知・財布・スコアカードと同じ決め方）。
 *
 * 式を作る（1 回だけ。作った式は docs/reviews/2026-12-15-shadow-v2-frozen.json に固定する）:
 *   npx tsx scripts/review-20261215-shadow-v2.ts --fit --from 2026-06-01 --to 2026-11-29 --output <JSON>
 * 答え合わせ（毎晩 daily-line-summary.sh から）:
 *   npx tsx scripts/review-20261215-shadow-v2.ts --apply docs/reviews/2026-12-15-shadow-v2-frozen.json --from 2026-12-15 --to <昨日> --output <JSON>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { settleTrifectaBuy } from "../src/domain/buySettlement";
import { SHADOW_FEATURE_NAMES, fitLogistic, judgeShadow, shadowFeatures, shrinkByBand, type ShadowFrozen, type ShadowProgramBoat } from "../src/domain/shadowV2";
import { loadTrifectaFacts } from "./lib/trifectaFacts";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const FROM = arg("--from", "2026-06-01");
const TO = arg("--to", "2026-11-29");
const OUTPUT = arg("--output", "");
const db = new DatabaseSync(process.env.BOAT_PON_DB_URI ?? "file:data/boat.sqlite?mode=ro", { readOnly: true });

type Row = { raceId: string; date: string; selection: string; odds: number; boats: ShadowProgramBoat[]; status: "hit" | "miss"; payoutYen: number | null };

function loadRows(): Row[] {
  const decisions = db.prepare(`
    SELECT d.race_id, d.date, d.selection, d.current_odds, p.raw_json
    FROM decision_history d JOIN official_programs p ON p.race_id = d.race_id
    WHERE d.run_kind = 'paper-live' AND d.bet_type = '3連単' AND d.date >= ? AND d.date <= ? AND d.current_odds IS NOT NULL
    ORDER BY d.date, d.race_id
  `).all(FROM, TO) as Array<{ race_id: string; date: string; selection: string; current_odds: number; raw_json: string }>;
  const facts = loadTrifectaFacts(db, decisions.map((d) => d.race_id));
  const rows: Row[] = [];
  for (const d of decisions) {
    let boats: ShadowProgramBoat[] = [];
    try { boats = (JSON.parse(d.raw_json) as { boats?: ShadowProgramBoat[] }).boats ?? []; } catch { continue; }
    const settlement = settleTrifectaBuy(d.selection, facts.get(d.race_id)!);
    // 返還・結果待ちは数えない（買っていないのと同じ）
    if (settlement.status !== "hit" && settlement.status !== "miss") continue;
    rows.push({ raceId: d.race_id, date: d.date, selection: d.selection, odds: d.current_odds, boats, status: settlement.status, payoutYen: settlement.payoutYen });
  }
  return rows;
}

const rows = loadRows();

if (args.includes("--fit")) {
  const usable = rows.map((r) => ({ r, x: shadowFeatures(r.selection, r.odds, r.boats) })).filter((u): u is { r: Row; x: number[] } => u.x != null);
  const coefficients = fitLogistic(usable.map((u) => u.x), usable.map((u) => (u.r.status === "hit" ? 1 : 0)), 1);
  const hits = usable.filter((u) => u.r.status === "hit" && u.r.payoutYen != null);
  const frozen: ShadowFrozen = {
    name: "新方式 v2（市場の確率＋番組表の補正＋締切直前のオッズの縮み）",
    fittedOn: { from: FROM, to: TO, rows: usable.length, hits: hits.length },
    featureNames: SHADOW_FEATURE_NAMES,
    coefficients,
    shrinkByBand: shrinkByBand(hits.map((u) => ({ odds: u.r.odds, payoutYen: u.r.payoutYen! }))),
    betRule: { minAdjustedExpectedValue: 1.0, stakeYen: 100 },
  };
  const text = `${JSON.stringify(frozen, null, 2)}\n`;
  if (OUTPUT) writeFileSync(OUTPUT, text);
  console.log(text);
} else if (args.includes("--apply")) {
  const frozen = JSON.parse(readFileSync(arg("--apply", ""), "utf8")) as ShadowFrozen;
  type Pick = { raceId: string; date: string; selection: string; odds: number; probability: number; adjustedExpectedValue: number; status: string; payoutYen: number | null };
  const picks: Pick[] = [];
  let judged = 0;
  for (const r of rows) {
    const j = judgeShadow(frozen, r.selection, r.odds, r.boats);
    if (!j) continue;
    judged += 1;
    if (j.bet) picks.push({ raceId: r.raceId, date: r.date, selection: r.selection, odds: r.odds, probability: j.probability, adjustedExpectedValue: j.adjustedExpectedValue, status: r.status, payoutYen: r.payoutYen });
  }
  const summarize = (list: Pick[]) => {
    const stakeYen = list.length * frozen.betRule.stakeYen;
    const payoutYen = list.reduce((s, p) => s + (p.status === "hit" ? (p.payoutYen ?? 0) * (frozen.betRule.stakeYen / 100) : 0), 0);
    const hits = list.filter((p) => p.status === "hit").length;
    return { picks: list.length, hits, stakeYen, payoutYen, roi: stakeYen > 0 ? payoutYen / stakeYen : null };
  };
  const months = [...new Set(picks.map((p) => p.date.slice(0, 7)))].sort();
  const report = {
    generatedAt: new Date().toISOString(),
    from: FROM,
    to: TO,
    frozen: arg("--apply", ""),
    note: "通知・BUY には使わない並走の記録。式と基準は固定（途中の数字で変えない）",
    judgedRaces: judged,
    all: summarize(picks),
    byMonth: months.map((month) => ({ month, ...summarize(picks.filter((p) => p.date.startsWith(month))) })),
    picks,
  };
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (OUTPUT) writeFileSync(OUTPUT, text);
  console.log(JSON.stringify({ judgedRaces: judged, ...report.all }));
} else {
  console.error("--fit か --apply <JSON> を付けてください");
  process.exit(1);
}
