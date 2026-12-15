/**
 * 並走記録「新方式 v2」（2026-12-15〜、ユーザーの選択）。通知・BUY・ライブの経路には入れない。毎晩、読み取りだけで答え合わせをする。
 *
 * 考え方（docs/reviews/2026-12-15-shadow-v2-preregistration.md）:
 * - 土台は市場の確率（0.75 ÷ 判定時のオッズ）。v3 の推定はどのレースでもほぼ 6% で、市場に足しても情報が無かった（z=0.49）。
 * - 番組表の材料（1〜3 号艇の級別・勝率と外枠との差、1 号艇のモーター）で少しだけ補正する（ロジスティック回帰）。
 * - 締切直前にオッズが縮む分を割り引く（当たった買い目の「確定の払戻 ÷ 判定時のオッズ」の中央値を、オッズの帯ごとに使う）。
 * - 割り引いた期待値が基準を超えた買い目だけを「買う」と記録する。
 *
 * 購入の推奨ではない（paper）。回収率は検証の指標。
 */

/** 番組表の 1 艇（official_programs.raw_json の boats の一部）。 */
export type ShadowProgramBoat = {
  course: number;
  className?: string | null;
  nationalWinRate?: number | null;
  motorTop2Rate?: number | null;
};

export const SHADOW_FEATURE_NAMES = [
  "logit(市場の確率)",
  "1号艇がA級",
  "2号艇がA級",
  "3号艇がA級",
  "4〜6号艇のA級の人数",
  "1号艇の勝率 − 外枠最強",
  "2号艇の勝率 − 外枠最強",
  "3号艇の勝率 − 外枠最強",
  "1号艇のモーター − 6艇平均",
  "買い目が1-2-3",
] as const;

/** オッズの帯の右端（右を含む）。最後は上限なし。 */
export const SHADOW_ODDS_BANDS = [5, 10, 20, 40, 80, Number.POSITIVE_INFINITY] as const;

export type ShadowFrozen = {
  name: string;
  fittedOn: { from: string; to: string; rows: number; hits: number };
  featureNames: readonly string[];
  /** [切片, 各材料の係数]。 */
  coefficients: number[];
  /** SHADOW_ODDS_BANDS の帯ごとの「確定の払戻 ÷ 判定時のオッズ」の中央値。 */
  shrinkByBand: number[];
  betRule: { minAdjustedExpectedValue: number; stakeYen: number };
};

/** 市場の取り分（控除率 25%）を引いた、オッズから見た確率。 */
export function marketProbability(odds: number): number {
  return 0.75 / odds;
}

const isA = (className: string | null | undefined) => typeof className === "string" && className.startsWith("A");
const num = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** 材料の並び（SHADOW_FEATURE_NAMES の順）。オッズや番組表が足りなければ null（そのレースは記録しない）。 */
export function shadowFeatures(selection: string, odds: number, boats: ShadowProgramBoat[]): number[] | null {
  if (!(odds > 1) || !/^[1-6]-[1-6]-[1-6]$/.test(selection)) return null;
  const byCourse = new Map(boats.map((b) => [b.course, b]));
  if ([1, 2, 3, 4, 5, 6].some((c) => !byCourse.has(c))) return null;
  const boat = (c: number) => byCourse.get(c)!;
  const win = [1, 2, 3, 4, 5, 6].map((c) => num(boat(c).nationalWinRate));
  const motor = [1, 2, 3, 4, 5, 6].map((c) => num(boat(c).motorTop2Rate));
  if (win.some((w) => w == null) || motor.some((m) => m == null)) return null;
  const w = win as number[];
  const m = motor as number[];
  const bestOuter = Math.max(w[3], w[4], w[5]);
  const motorMean = m.reduce((a, b) => a + b, 0) / 6;
  const p = marketProbability(odds);
  return [
    Math.log(p / (1 - p)),
    isA(boat(1).className) ? 1 : 0,
    isA(boat(2).className) ? 1 : 0,
    isA(boat(3).className) ? 1 : 0,
    [4, 5, 6].filter((c) => isA(boat(c).className)).length,
    w[0] - bestOuter,
    w[1] - bestOuter,
    w[2] - bestOuter,
    m[0] - motorMean,
    selection === "1-2-3" ? 1 : 0,
  ];
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function predictProbability(coefficients: number[], features: number[]): number {
  let z = coefficients[0];
  for (let i = 0; i < features.length; i += 1) z += coefficients[i + 1] * features[i];
  return sigmoid(z);
}

export function oddsBandIndex(odds: number): number {
  const index = SHADOW_ODDS_BANDS.findIndex((edge) => odds <= edge);
  return index < 0 ? SHADOW_ODDS_BANDS.length - 1 : index;
}

export type ShadowJudgement = { probability: number; shrink: number; adjustedExpectedValue: number; bet: boolean };

export function judgeShadow(frozen: ShadowFrozen, selection: string, odds: number, boats: ShadowProgramBoat[]): ShadowJudgement | null {
  const features = shadowFeatures(selection, odds, boats);
  if (!features) return null;
  const probability = predictProbability(frozen.coefficients, features);
  const shrink = frozen.shrinkByBand[oddsBandIndex(odds)];
  const adjustedExpectedValue = probability * odds * shrink;
  return { probability, shrink, adjustedExpectedValue, bet: adjustedExpectedValue > frozen.betRule.minAdjustedExpectedValue };
}

/** 連立方程式 A x = b（ガウスの消去法・部分ピボット）。 */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c += 1) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** L2 罰則つきロジスティック回帰（切片には罰則をかけない）。ニュートン法。返り値は [切片, 係数...]。 */
export function fitLogistic(rows: number[][], hits: number[], l2 = 1, iterations = 60): number[] {
  const k = rows[0].length + 1;
  const beta = new Array<number>(k).fill(0);
  for (let it = 0; it < iterations; it += 1) {
    const h = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const g = new Array<number>(k).fill(0);
    for (let i = 0; i < rows.length; i += 1) {
      const x = [1, ...rows[i]];
      const p = sigmoid(x.reduce((s, v, j) => s + v * beta[j], 0));
      const w = p * (1 - p);
      for (let a = 0; a < k; a += 1) {
        g[a] += x[a] * (hits[i] - p);
        for (let b = a; b < k; b += 1) h[a][b] += x[a] * x[b] * w;
      }
    }
    for (let a = 0; a < k; a += 1) for (let b = 0; b < a; b += 1) h[a][b] = h[b][a];
    for (let a = 1; a < k; a += 1) { h[a][a] += l2; g[a] -= l2 * beta[a]; }
    const step = solve(h, g);
    let moved = 0;
    for (let a = 0; a < k; a += 1) { beta[a] += step[a]; moved = Math.max(moved, Math.abs(step[a])); }
    if (moved < 1e-10) break;
  }
  return beta;
}

const median = (values: number[]) => {
  if (values.length === 0) return 1;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** 当たった買い目の「確定の払戻 ÷ 判定時のオッズ」の中央値を帯ごとに。当たりが無い帯は 1（割り引かない）。 */
export function shrinkByBand(hitsOnly: Array<{ odds: number; payoutYen: number }>): number[] {
  return SHADOW_ODDS_BANDS.map((_, band) => median(hitsOnly.filter((h) => oddsBandIndex(h.odds) === band).map((h) => h.payoutYen / 100 / h.odds)));
}
