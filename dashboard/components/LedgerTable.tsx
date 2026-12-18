import type { LedgerSummary } from "@/lib/types";
import { monthLabel } from "@/lib/format";
import { RoiBar } from "./RoiBar";

/** 締切前に通知できた BUY の、月ごとの成績。 */
export function LedgerTable({ ledger }: { ledger: LedgerSummary }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>月</th><th>BUY</th><th>精算済み</th><th>的中</th><th>回収率（公式払戻）</th></tr>
        </thead>
        <tbody>
          {ledger.byMonth.map((m) => (
            <tr key={m.month}>
              <td>{monthLabel(m.month)}</td>
              <td>{m.buys}</td>
              <td>{m.settled}</td>
              <td>{m.hits}</td>
              <td><RoiBar roi={m.officialRoi} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
