import { percent } from "@/lib/format";

/**
 * 回収率を、表のセルの中の小さな横棒で見せる。縦の線が 100%（元が取れる線）。
 * 数字も必ず並べて出す（棒の長さだけに頼らない）。
 */
export function RoiBar({ roi, max = 2 }: { roi: number | null; max?: number }) {
  const width = roi == null ? 0 : Math.min(roi / max, 1) * 100;
  return (
    <span className="roi-cell">
      <span>{percent(roi)}</span>
      <span className="roi-bar" aria-hidden="true">
        <span style={{ width: `${width}%` }} />
        <i style={{ left: `${(1 / max) * 100}%` }} />
      </span>
    </span>
  );
}
