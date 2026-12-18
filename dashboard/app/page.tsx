/**
 * トップページ（Server Component）。
 *
 * App Router では、"use client" を付けない部品は Server Component になる。ここではビルドのときに JSON を読み、
 * できた HTML に数字を埋め込む。ブラウザに送る JS は、ホバーが要るグラフ（WalletChart）の分だけになる。
 */
import { LedgerTable } from "@/components/LedgerTable";
import { ShadowPanel } from "@/components/ShadowPanel";
import { StatTile } from "@/components/StatTile";
import { WalletChart } from "@/components/WalletChart";
import { dateTime, monthDay, percent, signedYen, yen } from "@/lib/format";
import { loadDashboardData } from "@/lib/loadData";

export default function Page() {
  const data = loadDashboardData();
  const current = data.wallets[data.wallets.length - 1];
  const startYen = current?.startYen ?? 10_000;
  const ledger = data.buyLedger;
  const shadow = data.shadowV2;

  return (
    <main className="page">
      <header className="header">
        <p>
          {data.source === "sample" ? (
            <span className="badge sample">サンプル（架空の数字）</span>
          ) : (
            <span className="badge">実データ</span>
          )}
          {monthDay(data.asOf)} まで・{dateTime(data.generatedAt)} 更新
        </p>
        <h1>boat-pon 成績ダッシュボード</h1>
        <p>ボートレースの確率予測を、締切 5 分前に固定した記録で答え合わせしています。</p>
      </header>

      <p className="notice">
        すべて検証のための仮想の記録（1 回 100 円で買ったとした場合）です。購入の推奨ではありません。
        回収率は公式の確定払戻で数えています。
      </p>

      <section className="tiles" aria-label="いまの数字">
        {current && (
          <StatTile
            label={`現役の財布（${current.name}）`}
            value={yen(current.balanceYen)}
            sub={`${yen(current.startYen)}から ${signedYen(current.balanceYen - current.startYen)}`}
          />
        )}
        <StatTile label="締切前に届いた BUY（通算）" value={`${ledger.hits} / ${ledger.settled}`} sub={`的中率 ${percent(ledger.settled ? ledger.hits / ledger.settled : null)}`} />
        <StatTile label="BUY の回収率（通算）" value={percent(ledger.officialRoi)} sub="100% を超えると元が取れる" />
        {shadow && (
          <StatTile label="新方式 v2 の判定まで" value={`${shadow.all.picks} / ${shadow.targetPicks}`} sub={`いまの回収率 ${percent(shadow.all.roi)}（参考）`} />
        )}
      </section>

      <section className="card">
        <h2>仮想の財布の推移</h2>
        <p className="lead">BUY の決め方を変えるたびに「代」を替え、どの代も 1 万円から始めています。線にマウスを乗せると、その日の資産が出ます。</p>
        <WalletChart wallets={data.wallets} startYen={startYen} />
      </section>

      <div className="grid-2">
        <section className="card">
          <h2>月ごとの BUY の成績</h2>
          <p className="lead">縦の線が 100%（元が取れる線）です。</p>
          <LedgerTable ledger={ledger} />
        </section>
        <section className="card">
          <h2>並走記録「新方式 v2」</h2>
          <p className="lead">通知や BUY には使わず、記録だけを取っている新しい予測方式です。</p>
          <ShadowPanel shadow={shadow} />
        </section>
      </div>

      <footer>
        データの作り方: 本番の DB を読むだけのスクリプト（scripts/export-dashboard-data.ts）が JSON を書き出し、このページはビルドのときにそれを読みます。
      </footer>
    </main>
  );
}
