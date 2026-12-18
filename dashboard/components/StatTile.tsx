/** 大きな数字 1 つを見せるタイル。グラフにするほどでもない「いまの値」はタイルが読みやすい。 */
export function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <p className="label">{label}</p>
      <p className="value">{value}</p>
      {sub && <p className="sub">{sub}</p>}
    </div>
  );
}
