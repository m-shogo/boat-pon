# boat-pon — AI エージェント向け運用ガイド

2026-10-14 にユーザーの指示（マスター権限）で全面改訂した。古い版は git の履歴にある。

最初に [`docs/knowledge-base.md`](docs/knowledge-base.md)（確定した結論・撤回した結論・罠・教訓）を読む。

## 1. 絶対に守ること（例外なし）

- 自動投票・自動購入・ログイン情報の保存・投票サイトの操作をしない（実装もしない）。
- BUY は検証のための候補で、購入指示ではない。ROI は検証の指標で、購入の推奨ではない。
- `data/` と `backups/` を消さない。DB の行やテーブルを DELETE・DROP しない。
- 秘密情報（`.env`、LINE のトークン、`data/private/` の認証ファイル）を表示・コミットしない。

## 2. ユーザーの承認が要ること

- `app_settings`（BUY の条件・賭け金・1日の上限）の変更。提案は「変更するキー・変更前と後・根拠（件数と公式払戻の ROI）・戻し方」で出して止まる。
- 判定ロジック（`src/domain/decision.ts` の `judgeCandidate`）の変更。事前登録した forward の検証と一緒に提案する。
- launchd の登録・停止・再開（自動実行では安全判定で拒否される。コマンドを用意して渡す）。
- 公式サイトへの新しい種類の取得、PR のマージ、main への直接の push。
- 判定の記録（`decision_history`）と通知の記録（`notification_log`）を手で書き換えること。

## 3. 自分の判断でやってよいこと

- 読み取り専用の分析・監査・スコアカード・成長レポート・テスト。
- 公式アーカイブ（K ファイル）の再パースで、`race_results` / `race_payouts` / `race_entries` / `race_conditions` を作り直すこと。元ファイルから決まる値の upsert に限る。夜間（21:05〜07:30）に実行し、件数をログに残す。
- 公式アーカイブ（K・B ファイル）の、欠けた日の取り直し。夜間に、1.5秒以上の間隔で、1回 200 ファイルまで。
- 直前情報（beforeinfo）の取りこぼしの補完（`scripts/backfill-beforeinfo.ts`、2026-11-20〜）。締切を過ぎたレースだけ、1.5秒以上の間隔で。締切前に取れた記録は上書きしない（展示は 6 艇そろっていないときだけ `official_backfill` で書く）。毎晩の daily-notify の最後に 1 晩 600 ページまで（公式のページは 1 枚 約 10 秒。約 2 時間）。加えて、残りが無くなるまで、recovery-nightly が夜中に 1 晩 2,300 ページまで（2026-12-15 にユーザーが承認。合わせて 1 晩 2,900 ページまで）。起動したときにも `beforeinfo-backfill-boot` で 1 回 300 ページまで（2026-12-15〜。LINE は送らない）。3 回取っても何も書けなかったレース（欠場で 5 艇・無風・中止など）と 10 回取得に失敗したレースは諦める（`beforeinfo_backfill_attempts`。`--include-given-up` で取り直せる）。2 つ同時には動かない（`data/locks/backfill-beforeinfo.lock`）。
- コードの修正・コミット・作業ブランチへの push。ライブ経路への反映は「6. 作業コピーと反映」に従う。

## 4. いまの方針: 撤退後の最小運用（2026-10-08〜）

- **利益の edge は無い（確定）。** 事前登録した T-5 市場残差の検証は、forward 9,417 レースで全月とも市場に負けた。late money も REJECT。締切前に通知できた paper-live の BUY は、2026-10-09 までの 32件で 0 的中。根拠は [`docs/reviews/2026-10-07-strict-review.md`](docs/reviews/2026-10-07-strict-review.md) と [`docs/knowledge-base.md`](docs/knowledge-base.md)。
- 目標は2つだけ: **当たり外れを正しく・すぐに伝える**、**確率の精度を上げ続ける**（物差しは市場補正の確率）。
- やらないこと: 新しい ROI 探索・条件の細分化、研究基盤（governance・publication・ledger・executor など）の増築、研究工場の再開。
- 精度の改善は「スコアカードのどの数字が・どれだけ動くか」を先に書けるものだけにする。
- **育成枠（2026-11-17〜、ユーザーの指示）**: メインとは別に、選手・機材の材料から「市場＋自分の材料」の予想を育てる。決まりと台帳は [`docs/reviews/2026-11-17-second-prediction-track.md`](docs/reviews/2026-11-17-second-prediction-track.md)。物差しは「市場に足して効くか」（前半で選び、後半で確かめ、forward で確認）。試したものは外れも台帳に書く。回収率は最後に 1 回だけ数える。通知・BUY・ライブの経路には入れず、読み取りだけのスクリプトで進める（上の「やらないこと」の例外は、この枠の中だけ）。

## 5. 記録と検証のルール（2026-10 の失敗から）

- **成績は行動できた時点で数える。** 判定は行動の締め切り（締切 5 分前）で固定する。BUY を通知したら、そこで固定する。締切後に判定を上書きしない（2026-10-08 の調査では、BUY の 82% が締切後に付いたラベルだった）。
- **「成功」の表示を信じない。** 件数・更新時刻・中身で確かめる（スコアカードの「注意」、`npm run audit:data-integrity`）。止まっていたのに成功扱いだった例: 認可切れの収集（32日）、無音の ChatGPT タスク（12日）、権限確認で止まった予約タスク、常に「精算 0件」の週次レビュー。
- **結論は repo に書く。** 判断に効く結論は [`docs/knowledge-base.md`](docs/knowledge-base.md) に根拠つきで書く。エージェントの memory だけに置かない（2026-06-05 の「利益化不可能」は memory にしか無く、4か月作業が続いた）。
- **数字は実測してから書く。** ROI は公式払戻で出す。`current_odds`（判定時の表示）は確定払戻より楽観的で、T-5 オッズでも確定は平均して表示の 95%。
- **仮想の財布は代ごと（2026-10-15〜、ユーザーの要望）**: どの代も1万円から、締切前に届いた BUY を毎回100円買ったときの資産を、日次・週次まとめと通知に出す。0円を割っても続ける（`src/domain/bankroll.ts` の `WALLETS`。⚓ 初代＝7/20〜10/9・引退、⚓ 2代目＝10/10〜11/17・引退、🚤 3代目＝11/18〜・現役。3代目から BUY は本命予想: 市場補正の確率が 22% 以上の買い目・1日 2 件まで。`src/domain/favoriteBuy.ts`、事前登録は [`docs/reviews/2026-11-16-favorite-buy-preregistration.md`](docs/reviews/2026-11-16-favorite-buy-preregistration.md)）。**BUY の判定を変えたら（判定ロジック・app_settings・モデルの入れ替え）、同じコミットで `WALLETS` に次の代を足す。** いまの代は前の日で引退して最後の資産のまま残り、次の代が1万円から始まる。それ以外では代を変えない（資産は続ける）。
- **目的監査をする。** 20 PR か週1回の早い方で、「直近の作業は次の判定を前に進めたか」を確かめる。補強ばかりなら止める。

## 6. 作業コピーと反映

- `/Users/m-shogo/Developer/personal/boat-pon` は launchd の本番実行場所。**ここでブランチを切り替えたり、作業したりしない。**
- 開発は `git worktree add ../boat-pon-<作業名> -b <ブランチ>` で別のディレクトリに作る。データを読むスクリプトは、本番の作業コピーをカレントにして worktree 側のスクリプトを実行する。
- 本番への反映は、テストを通してから本番の作業コピーで `git merge --ff-only <ブランチ>` をして push する。auto-odds・通知などライブ経路の変更は、レースの無い 21:05〜07:30 にだけ反映する。実行中のジョブがあれば終わるまで待つ。
- 本番の作業コピーは **main** で動かす（2026-11-16 に main を 10月版までそろえた）。新しい枝は、必ず最新の main から、別の worktree で切る。
- セッションの最初に `git -C /Users/m-shogo/Developer/personal/boat-pon branch --show-current` を見る。main でなければ退行を疑い、ユーザーに伝える（2026-10-30 に別のエージェントが古い main の枝へ切り替え、本番が 17日間 10月より前のコードで動いた。[`docs/reviews/2026-11-16-regression-and-roadmap.md`](docs/reviews/2026-11-16-regression-and-roadmap.md)）。

## 7. 動いているもの（2026-10-15 時点）

| ジョブ | いつ | すること |
|---|---|---|
| auto-odds | 08:00〜21:05、5分ごと | オッズの取得、直前情報のその場取得（締切 5〜25 分前で無いもの）、判定（締め切りと通知で固定。11/18 からは BUY＝本命予想、v3 の BUY は WATCH に下げて記録だけ）、BUY 通知（T-10/T-5 で BUY、締切 5 分以上前） |
| auto-exhibition | 30分ごと | 直前情報の一括取得 |
| daily-programs | 01:00〜07:30 に数回 | 番組表の取り込み。直近 400 日で欠けた日は公式アーカイブから取り直す（夜間だけ・1回 200 ファイルまで） |
| daily-results | 21:30 | 結果と全券種の払戻の取り込み、手元に K ファイルが無い日の取り直し（直近 200 日・公式アーカイブ・夜間だけ・1回 200 ファイルまで）、欠けた日の払戻の埋め戻し（手元の K ファイルから。昼に動いた回は 5 日分まで）、確定結果の通知（速報と同じなら省く） |
| daily-notify | 21:30 | `daily-line-summary.sh`: 成長ループ（週1の改善処理 → スコアカードを `data/reports/scorecard/` に記録）→ 締切前のオッズの時系列・直前情報（展示・風など、2026-12-15〜）と、取り直せない記録（判定・通知・設定）の書き出し（`data/exports/`、Google Drive に複製）→ 今日の BUY の当たり外れ（速報が未送信の分を公式の結果ページで）→ 日次まとめ → 育成枠の第 1 版の答え合わせ・並走記録「新方式 v2」の答え合わせ（12/15〜、通知・BUY には使わない。`docs/reviews/2026-12-15-shadow-v2-preregistration.md`）とあなたの予想の採点（`data/reports/second-track/`。次の晩のスコアカードに載る。判定は 12/15 に 1 回だけ）→ 月1回の DB の点検（`monthly-db-check.ts`。壊れていないか・書き出しから戻せるか・複製先）→ 直前情報の取りこぼしの補完（1 晩 600 ページまで・約 2 時間） |
| weekly-forward-notify | 月曜 09:00 | 週次の成長まとめ（`report-growth.ts --no-months` → 先週との比較を LINE で1通）。名前は旧名のまま |
| buy-results-fast | 10分ごと | 当たり外れの速報（`scripts/notify-buy-results-fast.ts`。締切の8〜120分後に公式の結果ページを見る）。2026-10-15 にユーザーが登録 |
| recovery-nightly | 00:30 | `scripts/recovery-nightly.sh`（2026-12-15〜）: daily-notify・daily-results が終わるのを待ってから、一度も取れていない選手のコース別・期別ページを取る（1 晩 1,200 人・1 ページずつ 1.6 秒以上あけて・07:30 まで。3 回失敗した選手は飛ばす。`data/recovery/racer-failures.jsonl`）→ 残りの時間で、直前情報の取りこぼしを取る（1 晩 2,300 ページまで・07:30 まで。続けて 10 回失敗したら止める）。欠けが 0 になれば何もせずに終わる |
| beforeinfo-backfill-boot | 起動（ログイン）したとき（未登録） | `scripts/beforeinfo-backfill-boot.sh`（2026-12-15〜）: ネットワークを待ってから、直前情報の取りこぼしの補完を 1 回 300 ページまで。21:30 に電源が切れていた晩の分を拾う。LINE は送らない。daily-notify の補完と重なったら後から来た方は何もしない |
| 公開版スコアカード（未登録） | 22:15 | `scripts/publish-accuracy-scorecard.sh`。ChatGPT のタスクが読む。登録はユーザー作業 |

止めたもの（2026-10-15 にユーザーが `launchctl bootout`）: 研究工場（self-hosted runner・認可切れの private capture）、週次レビュー（`com.shogo.boat-pon.weekly-review`）。再起動で戻らないよう `launchctl disable` も要る（ユーザー作業）。研究用のリモートブランチ 2,438 本も 10/15 にユーザーが削除した（残りは main・作業ブランチなど 5 本）。研究用の GitHub のワークフローは、main に入れば止まる（2026-10-15 にファイルを外した）。

## 7.5 構成（2026-10-15〜 最小構成）

- 撤退前の研究基盤・研究コード・研究計画の文書・旧レポート（約 2,450 ファイル）は main から外した。外す前の状態はタグ `archive/before-minimal-20261015`。**読まない・戻さない**のが原則。戻すのは、ユーザーが決めた決定的な実験に必要なときだけ（`git checkout archive/before-minimal-20261015 -- <path>`）。
- 残したのは、launchd の入口から import をたどって届くファイルと、そのテスト・画面・文書だけ。新しいファイルを足すときは「ライブ経路・通知・精度・監査のどれに使うか」をコミットに書く。使わなくなったら消す。
- 少しずつ遅くなる処理・ディスク・LINE の送信失敗は、毎晩のスコアカードが見張る（目安を超えたら日次の LINE の「注意」に出る）。

## 8. データの注意（監査 2026-10-14、[`docs/reviews/2026-10-14-data-audit.md`](docs/reviews/2026-10-14-data-audit.md)）

- 番組表の 2025-11-21〜2026-05-19 の欠けは、2026-11-16 に公式アーカイブから取り直して埋めた。この期間の判定の記録は当時作られていないので、後から作った判定は「行動できた記録」ではない。
- 過去の `race_payouts` は、2026-11-17 に K ファイルから読み直して全期間そろえた（全 7 券種・拡連複 3 行・同着の 2 つ目の払戻。[`docs/reviews/2026-11-17-payout-history-reparse.md`](docs/reviews/2026-11-17-payout-history-reparse.md)）。別のレースの払戻が誤って付いた 27 行（下関の 6 レース）は残っている。単勝・複勝には人気が無い。
- 「返還」の印: `race_payouts`・`race_conditions` は直した（特払いを返還にしない）。**`race_results.returned` は古い読み方のまま**で、特払いのあるレースにも付き、買い目の艇がフライングでも付かないことがある。**BUY の当たり外れは買い目ごとに決める**（`src/domain/buySettlement.ts` の `settleTrifectaBuy`。通知・財布・スコアカードは必ずこれを使い、`race_results` の 1 行だけで決めない）。分析は 2010年以降を使う。
- 判定の記録は、2026-10-10 以降が「行動できた記録」。それより前の BUY には、締切後に付いたラベルが混ざる（スコアカードが通知の時刻で分ける）。

## 9. コマンド

- パッケージ管理は CI と同じ npm（`npm ci`）。`npm run verify`（typecheck + test + build）。`npm test` は macOS でも全件通る。
- `npm run report:accuracy-scorecard` … 当たり外れ・精度・収集・ジョブの稼働・成長
- `npm run audit:data-integrity` … 過去データの監査
- `npm run report:growth` … 1週間前・1か月前・半年前との比較（半年分で約5分。`--no-months` は直近60日だけで数秒〜数十秒）
- `npx tsx scripts/monthly-db-check.ts --output <一時ファイル>` … DB の点検と復旧の練習を手で（本番の DB は読むだけ。約5〜7分）。何年先も壊れないための備えは [`docs/reviews/2026-10-16-longevity-and-pro-practices.md`](docs/reviews/2026-10-16-longevity-and-pro-practices.md)
- 検証の再現（読み取りだけ）: `npm run review:crosspool`（券種間のずれ、K11）・`npm run review:benter`（ベンター式、K12）
- `npx tsx scripts/add-my-pick.ts --venue 大村 --race 5 --pick "1-2-3,1-3-2"` … あなたの予想を締切前に記録（締切後は記録しない。`data/my-picks/picks.jsonl`）。採点は `npx tsx scripts/report-my-picks.ts`
- `npx tsx scripts/notify-line.ts daily --date YYYY-MM-DD --preview` … LINE の文面の確認（送らない・DB に書かない）。週次は `weekly --preview`
- 判定の再現: `npm run review:t5-residual` / `npm run review:late-money`（読み取り専用）
- npm スクリプトは 36 個だけ（2026-10-15 に 264 個から減らした）。一覧は `package.json`
