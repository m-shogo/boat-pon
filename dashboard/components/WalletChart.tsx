"use client";
/**
 * 仮想の財布の資産の折れ線グラフ（代ごとに 1 本）。
 *
 * "use client" を付けたのは、マウスの位置（state）や画面の幅（ResizeObserver）を使うため。
 * それ以外の部品は Server Component のままにして、ブラウザに送る JS を小さくしている。
 *
 * グラフのライブラリは使わず SVG を手で書いている。目盛り・線・ホバーの仕組みが全部見えるので、学ぶのにちょうどよい。
 */
import { useMemo, useRef, useState, useEffect, type PointerEvent } from "react";
import type { WalletSeries } from "@/lib/types";
import { monthDay, signedYen, yen } from "@/lib/format";

const HEIGHT = 280;
const MARGIN = { top: 16, right: 72, bottom: 28, left: 64 };
const DAY = 86_400_000;

const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
const seriesColor = (generation: number) => `var(--series-${((generation - 1) % 3) + 1})`;

/** 親要素の幅を測るフック。画面の幅が変わっても SVG の文字が伸び縮みしないよう、実際の幅で描く。 */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(320, Math.floor(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** 見やすい目盛り（1・2・5 の倍数）を作る。 */
function niceTicks(min: number, max: number, count = 5): number[] {
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? power * 10;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);
  return ticks;
}

export function WalletChart({ wallets, startYen }: { wallets: WalletSeries[]; startYen: number }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  // useMemo: wallets と width が変わったときだけ計算し直す（ホバーのたびに目盛りを作り直さない）
  const scale = useMemo(() => {
    const allPoints = wallets.flatMap((w) => w.points);
    const times = allPoints.map((p) => toTime(p.date));
    const values = [...allPoints.map((p) => p.balanceYen), startYen];
    const t0 = Math.min(...times), t1 = Math.max(...times);
    const pad = (Math.max(...values) - Math.min(...values)) * 0.08 || 500;
    const v0 = Math.min(...values) - pad, v1 = Math.max(...values) + pad;
    const innerW = width - MARGIN.left - MARGIN.right;
    const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;
    const x = (t: number) => MARGIN.left + ((t - t0) / Math.max(t1 - t0, DAY)) * innerW;
    const y = (v: number) => MARGIN.top + (1 - (v - v0) / (v1 - v0)) * innerH;
    const yTicks = niceTicks(v0, v1);
    // 月の初日を横軸の目盛りにする
    const xTicks: number[] = [];
    const d = new Date(t0);
    for (let m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).getTime(); m <= t1; ) {
      xTicks.push(m);
      const next = new Date(m);
      m = Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 1);
    }
    return { t0, t1, x, y, yTicks, xTicks, innerW };
  }, [wallets, width, startYen]);

  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    const t = scale.t0 + ratio * (scale.t1 - scale.t0);
    setHoverTime(Math.round(t / DAY) * DAY);
  };

  // ホバーしている日の、各代の資産（その代の期間外なら出さない）
  const hovered = hoverTime == null ? [] : wallets.flatMap((w) => {
    const point = w.points.find((p) => toTime(p.date) === hoverTime);
    return point ? [{ wallet: w, point }] : [];
  });
  const hoverX = hoverTime == null ? 0 : scale.x(hoverTime);

  return (
    <div ref={ref}>
      <div className="card-head">
        <ul className="legend" aria-label="凡例">
          {wallets.map((w) => (
            <li key={w.generation}>
              <span className="swatch" style={{ background: seriesColor(w.generation) }} />
              {w.name}（{w.retired ? "引退" : "現役"}）
            </li>
          ))}
          <li><span className="swatch" style={{ background: "var(--text-secondary)", height: 1 }} />スタートの {yen(startYen)}</li>
        </ul>
        <button type="button" className="toggle" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
          {showTable ? "グラフで見る" : "表で見る"}
        </button>
      </div>

      {showTable ? (
        <WalletTable wallets={wallets} />
      ) : (
        <div className="chart">
          <svg width={width} height={HEIGHT} role="img" aria-label="代ごとの仮想の財布の資産の推移">
            <g className="axis">
              {scale.yTicks.map((v) => (
                <g key={v}>
                  <line className="gridline" x1={MARGIN.left} x2={width - MARGIN.right} y1={scale.y(v)} y2={scale.y(v)} />
                  <text x={MARGIN.left - 8} y={scale.y(v)} textAnchor="end" dominantBaseline="middle">{v.toLocaleString("ja-JP")}</text>
                </g>
              ))}
              {scale.xTicks.map((t) => (
                <text key={t} x={scale.x(t)} y={HEIGHT - 8} textAnchor="middle">{new Date(t).getUTCMonth() + 1}月</text>
              ))}
            </g>
            <line className="baseline" x1={MARGIN.left} x2={width - MARGIN.right} y1={scale.y(startYen)} y2={scale.y(startYen)} />

            {wallets.map((w) => {
              const d = w.points.map((p, i) => `${i === 0 ? "M" : "L"}${scale.x(toTime(p.date)).toFixed(1)},${scale.y(p.balanceYen).toFixed(1)}`).join("");
              const last = w.points[w.points.length - 1];
              return (
                <g key={w.generation}>
                  <path d={d} fill="none" stroke={seriesColor(w.generation)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {last && (
                    <text className="end-label" x={scale.x(toTime(last.date)) + 6} y={scale.y(last.balanceYen)} dominantBaseline="middle">
                      {w.name}
                    </text>
                  )}
                </g>
              );
            })}

            {hoverTime != null && hovered.length > 0 && (
              <g>
                <line className="crosshair" x1={hoverX} x2={hoverX} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
                {hovered.map(({ wallet, point }) => (
                  <circle key={wallet.generation} cx={hoverX} cy={scale.y(point.balanceYen)} r={4.5}
                    fill={seriesColor(wallet.generation)} stroke="var(--surface-1)" strokeWidth={2} />
                ))}
              </g>
            )}

            {/* 当たり判定用の透明な四角。線より大きくして、どこをなぞっても反応するようにする */}
            <rect x={MARGIN.left} y={MARGIN.top} width={scale.innerW} height={HEIGHT - MARGIN.top - MARGIN.bottom}
              fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHoverTime(null)} />
          </svg>

          {hoverTime != null && hovered.length > 0 && (
            <div className="tooltip" style={{ left: Math.min(hoverX + 12, width - 190) }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{monthDay(new Date(hoverTime).toISOString().slice(0, 10))}</div>
              {hovered.map(({ wallet, point }) => (
                <div className="row" key={wallet.generation}>
                  <span className="swatch" style={{ background: seriesColor(wallet.generation) }} />
                  {wallet.name}: {yen(point.balanceYen)}（{signedYen(point.balanceYen - wallet.startYen)}）
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** グラフと同じ中身の表（色が見分けにくい人・読み上げソフト向け）。 */
function WalletTable({ wallets }: { wallets: WalletSeries[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>代</th><th>期間</th><th>いまの資産</th><th>増減</th><th>最高</th><th>最低</th><th>回数</th><th>的中</th></tr>
        </thead>
        <tbody>
          {wallets.map((w) => (
            <tr key={w.generation}>
              <td>{w.name}（{w.retired ? "引退" : "現役"}）</td>
              <td>{monthDay(w.from)}〜{w.to ? monthDay(w.to) : ""}</td>
              <td>{yen(w.balanceYen)}</td>
              <td>{signedYen(w.balanceYen - w.startYen)}</td>
              <td>{yen(w.peakYen)}</td>
              <td>{yen(w.troughYen)}</td>
              <td>{w.bets}</td>
              <td>{w.hits}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
