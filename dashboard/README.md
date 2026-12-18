# boat-pon 成績ダッシュボード

ボートレースの確率予測の答え合わせ（仮想の財布・BUY の成績・並走記録「新方式 v2」）を見せる Next.js + TypeScript のアプリ。

- 用途: 精度・監査の可視化（読み取りだけ）。通知・BUY・ライブの経路には関わらない。
- すべて検証のための仮想の記録で、購入の推奨ではない。

## 動かし方

```bash
cd dashboard
npm ci
npm run dev        # http://localhost:3000 （実データが無ければサンプルで表示）
npm run build      # out/ に静的な HTML ができる
```

実データで見るとき（本番の作業コピーをカレントにして、DB は読むだけ）:

```bash
npx tsx scripts/export-dashboard-data.ts   # dashboard/data/dashboard.json を書く（Git には入らない）
cd dashboard && npm run dev
```

実データがあっても、サンプルで確かめたいときは `DASHBOARD_USE_SAMPLE=1 npm run build`。

## 構成

```
dashboard/
├── app/
│   ├── layout.tsx        外枠（<html>・<body>）
│   ├── page.tsx          トップページ（Server Component。ビルドのときに JSON を読む）
│   └── globals.css       色・余白（CSS 変数でライト・ダークを切り替え）
├── components/
│   ├── WalletChart.tsx   財布の折れ線（Client Component。SVG を手書き・ホバーで値を出す・表に切り替え）
│   ├── ShadowPanel.tsx   並走記録の進み具合と直近の「買い」
│   ├── LedgerTable.tsx   月ごとの BUY の成績
│   ├── RoiBar.tsx        回収率の小さな横棒（100% の線つき）
│   └── StatTile.tsx      大きな数字のタイル
├── lib/
│   ├── types.ts          JSON の形（書き出す側と同じ型を使う「契約」）
│   ├── loadData.ts       JSON を読む（実データ → 無ければサンプル）
│   └── format.ts         円・%・日付の整形
└── data/
    ├── sample.json       架空の数字（公開デモ・CI 用。Git に入れる）
    └── dashboard.json    実データ（Git に入れない）
```

## 設計で決めたこと（と、その理由）

| 決めたこと | 理由 |
|---|---|
| ルートの Vite アプリとは別の `dashboard/` に置き、`package.json` も分ける | 本番の launchd が動かす側（ルート）の依存やビルドに影響を出さないため。消すときもフォルダごと消せる |
| `output: "export"`（静的書き出し） | サーバーも DB も公開しなくて済む。Vercel・GitHub Pages などに無料で置ける |
| データは JSON ファイル 1 つ（`lib/types.ts` が形を決める） | 19GB の DB をアプリから直接読まない。書き出す側と読む側が同じ型を使うので、形がずれたら型チェックで気づける |
| 組み立ては `src/domain/dashboardExport.ts`（テストあり）、DB を読むのは `scripts/export-dashboard-data.ts` | DB に触らない純粋な関数に分けると、テストが速く・確実に書ける（このリポジトリの他の処理と同じやり方） |
| 実データは `.gitignore`、公開デモはサンプル | 公開しても困らない形にするため。レースの ID・あなたの予想（my-picks）・設定は書き出さない |
| グラフはライブラリを使わず SVG を手書き | 依存が増えず、目盛り・線・ホバーの仕組みが全部コードで追える |
| `"use client"` はグラフだけ | それ以外は Server Component のままにして、ブラウザに送る JS を減らす |
| グラフに「表で見る」切り替え・凡例・線の端の名前 | 色だけに頼らない（色覚の違い・読み上げソフト）。系列の色は「代」に固定する |
| 並走記録は回収率より「300 件までの進み具合」を先に出す | 事前登録で「300 件たまるまで途中の数字で判断しない」と決めているため |

## データの形を変えるとき

1. `lib/types.ts` を直し、`schemaVersion` を上げる
2. `src/domain/dashboardExport.ts` とそのテスト、`lib/loadData.ts` の確認を直す
3. `data/sample.json` を作り直す
