#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

TODAY=$(TZ=Asia/Tokyo date +%Y-%m-%d)
LOG_PREFIX="[$(TZ=Asia/Tokyo date '+%Y-%m-%d %H:%M:%S')]"

run_tsx() {
  if command -v node >/dev/null 2>&1 && [ -d node_modules/tsx ]; then
    node --import tsx "$@"
  elif command -v mise >/dev/null 2>&1; then
    mise exec -- node --import tsx "$@"
  else
    echo "${LOG_PREFIX} node/tsx not found (checked PATH and mise)" >&2
    return 127
  fi
}

# 成長ループ（登録済みのこのジョブで回す）: 週1回の改善処理 → スコアカード（履歴とイベントに記録）。
# どちらが失敗しても日次まとめは送る。スコアカードの注意は日次まとめに載る。
mkdir -p data/reports/scorecard
run_tsx scripts/run-accuracy-growth.ts --state-dir data/reports/scorecard || echo "${LOG_PREFIX} accuracy growth skipped or failed"
run_tsx scripts/report-accuracy-scorecard.ts --state-dir data/reports/scorecard --output data/reports/scorecard/latest.md --json-output data/reports/scorecard/latest.json || echo "${LOG_PREFIX} accuracy scorecard skipped or failed"

# 後から取り直せない締切前のオッズの時系列を、1日1ファイルで書き出す（直近7日の抜けも埋める。保存先の複製は BOAT_PON_EXPORT_MIRROR_DIR）。
run_tsx scripts/export-odds-timeseries.ts --from "$(TZ=Asia/Tokyo date -v-7d +%Y-%m-%d)" --to "$TODAY" --verify || echo "${LOG_PREFIX} odds timeseries export skipped or failed"
# 締切前に取れた直前情報（展示・天候・整備・並び・風向き）も取り直せないので、1日1ファイルで書き出す（書く前に、戻せるかを毎回確かめる）。
run_tsx scripts/export-beforeinfo.ts --from "$(TZ=Asia/Tokyo date -v-7d +%Y-%m-%d)" --to "$TODAY" || echo "${LOG_PREFIX} beforeinfo export skipped or failed"
# 取り直せない記録（判定・通知・設定）も、毎晩書き出して複製する（月の最初の回は月の控えも残す）。
run_tsx scripts/export-records.ts || echo "${LOG_PREFIX} records export skipped or failed"

# スリープ明けは名前解決を待ってから、公式の結果ページと LINE に繋ぐ
source scripts/lib/wait-for-network.sh
wait_for_network www.boatrace.jp
wait_for_network api.line.me

# 今日の BUY の当たり外れ（公式の結果ページ。1日最大5件）。10分ごとの速報が未登録でも、結果を当日中に届けて日次まとめに載せる。
run_tsx scripts/notify-buy-results-fast.ts --catch-up || echo "${LOG_PREFIX} buy results catch-up skipped or failed"

run_tsx scripts/notify-line.ts daily --date "$TODAY" || echo "${LOG_PREFIX} line daily skipped or failed"
echo "${LOG_PREFIX} line daily attempted: ${TODAY}"

# 育成枠の第 1 版の答え合わせ（11/18〜。判定は 12/15 に 1 回だけ）と、あなたの予想の採点。読むだけ（約5分）。日次まとめの後に回し、
# 結果は次の晩のスコアカードに載る（結果の取り込みが翌日になるので、もともと 1 日遅れ）。
mkdir -p data/reports/second-track
YESTERDAY="$(TZ=Asia/Tokyo date -v-1d +%Y-%m-%d)"
run_tsx scripts/review-20261117-factor-residual.ts --from 2026-11-18 --to "$YESTERDAY" --apply-frozen docs/reviews/2026-11-17-second-track-frozen-v1.json --frozen-output data/reports/second-track/forward-latest.json > /dev/null || echo "${LOG_PREFIX} second track forward skipped or failed"
# 並走記録「新方式 v2」（12/15〜。通知・BUY には使わない）の答え合わせ。読むだけ（数十秒）。docs/reviews/2026-12-15-shadow-v2-preregistration.md
run_tsx scripts/review-20261215-shadow-v2.ts --apply docs/reviews/2026-12-15-shadow-v2-frozen.json --from 2026-12-15 --to "$YESTERDAY" --output data/reports/second-track/shadow-v2-latest.json > /dev/null || echo "${LOG_PREFIX} shadow v2 skipped or failed"
run_tsx scripts/report-my-picks.ts --json-output data/reports/second-track/my-picks-latest.json > /dev/null || echo "${LOG_PREFIX} my picks report skipped or failed"

# 月1回の DB の点検（壊れていないか・書き出しから戻せるか・複製先）。前回から 28 日たつと動く（約5分）。日次まとめの後に回す。
run_tsx scripts/monthly-db-check.ts --if-due || echo "${LOG_PREFIX} monthly db check found problems or failed"

# 直前情報の取りこぼしを、締切の後に埋める（公式のページは 1 枚 約 10 秒かかるので、600 ページで約 2 時間。点検の後に回す。新しい日から順に・1.5 秒おき・1 晩 600 ページまで。締切前に取れた記録は上書きしない）。
# スリープなどで取れなかった展示・スタート展示の並び・風向きを、次の晩に埋める。7/1 からの分もこの順で少しずつ埋まる。
run_tsx scripts/backfill-beforeinfo.ts --from 2026-07-01 --limit 600 || echo "${LOG_PREFIX} beforeinfo backfill skipped or failed"
