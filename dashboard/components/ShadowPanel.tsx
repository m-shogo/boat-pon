import type { ShadowV2Summary } from "@/lib/types";
import { monthDay, percent, yen } from "@/lib/format";

/**
 * 並走記録「新方式 v2」。300 件たまるまでは途中の数字で判断しない（事前登録の決まり）ので、
 * 回収率より「判定までの進み具合」を一番上に出す。
 */
export function ShadowPanel({ shadow }: { shadow: ShadowV2Summary | null }) {
  if (!shadow) {
    return <p className="lead">まだ答え合わせのファイルがありません（毎晩の daily-notify が作ります）。</p>;
  }
  const progress = Math.min(shadow.all.picks / shadow.targetPicks, 1);
  return (
    <div>
      <p style={{ margin: 0, fontWeight: 600 }}>
        判定まで {shadow.all.picks} / {shadow.targetPicks} 件（{percent(progress, 0)}）
      </p>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={shadow.targetPicks} aria-valuenow={shadow.all.picks}
        aria-label="判定に必要な件数までの進み具合">
        <div style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="lead">
        {monthDay(shadow.from)}〜{monthDay(shadow.to)} に {shadow.judgedRaces.toLocaleString("ja-JP")} レースを判定。
        300 件たまったら、回収率の 95% の幅の下端が {percent(shadow.thresholdRoi, 0)} を超えるかで決めます。
        それまでの回収率は運の振れが大きいので、参考です。
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>直近の「買い」</th><th>買い目</th><th>オッズ</th><th>推定確率</th><th>期待値</th><th>結果</th></tr>
          </thead>
          <tbody>
            {shadow.recentPicks.map((p, i) => (
              <tr key={`${p.date}-${p.selection}-${i}`}>
                <td>{monthDay(p.date)}</td>
                <td>{p.selection}</td>
                <td>{p.odds.toFixed(1)}倍</td>
                <td>{percent(p.probability)}</td>
                <td>{p.adjustedExpectedValue.toFixed(2)}</td>
                <td className={p.status}>{p.status === "hit" ? `✓ 的中 ${yen(p.payoutYen ?? 0)}` : "× 外れ"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
