#!/bin/bash
# 取りこぼしの埋め戻し（夜間だけ・2026-12-15〜）。用途: 精度（選手のコース別・期別成績の欠けを埋める）と監査（残り件数を毎晩ログに出す）。
# - 選手ページ（コース別・期別）: 一度も取れていない選手だけ。1 ページずつ 1.6 秒以上あけて、1 晩 1,200 人（2,400 ページ）まで。
# - 直前情報: daily-notify の最後の 600 ページとは別に、選手ページの後の空き時間で 1 晩 2,300 ページまで（2026-12-15、ユーザーの承認。新しい日から順に・07:30 まで）。
# - 公式アーカイブ（K・B）: 埋めるのは daily-results / daily-programs。ここでは取らない。
# daily-notify・daily-results が動いている間は待つ（同じ公式サイトへの取得を重ねない）。07:30 を過ぎたら何もせずに終わる。
set -euo pipefail
cd "$(dirname "$0")/.."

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

is_night() {
  local hm=$((10#$(TZ=Asia/Tokyo date '+%H%M')))
  (( hm >= 2105 || hm < 730 ))
}

mkdir -p data/recovery
LOCK=data/recovery/recovery-nightly.lock
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "${LOG_PREFIX} recovery-nightly: 前の回が動いているので何もしない"
  exit 0
fi
trap 'rmdir "$LOCK"' EXIT

while pgrep -f 'scripts/daily-line-summary.sh|scripts/daily-results.sh|scripts/backfill-beforeinfo.ts' >/dev/null; do
  if ! is_night; then
    echo "${LOG_PREFIX} recovery-nightly: 夜の処理が終わらないまま 07:30 になったので止める"
    exit 0
  fi
  sleep 60
done

if ! is_night; then
  echo "${LOG_PREFIX} recovery-nightly: 夜間（21:05〜07:29）ではないので何もしない"
  exit 0
fi

echo "[$(TZ=Asia/Tokyo date '+%Y-%m-%d %H:%M:%S')] recovery-nightly: 選手ページ（一度も取れていない選手だけ・1 晩 1,200 人まで）"
run_tsx scripts/bulk-fetch-racer-stats.ts --missing-only --night-only --limit 1200 || echo "${LOG_PREFIX} racer stats partial failure (exit=$?)"

echo "[$(TZ=Asia/Tokyo date '+%Y-%m-%d %H:%M:%S')] recovery-nightly: 直前情報（締切後の取り直し・1 晩 2,300 ページまで）"
run_tsx scripts/backfill-beforeinfo.ts --from 2026-07-01 --night-only --limit 2300 || echo "${LOG_PREFIX} beforeinfo backfill partial failure (exit=$?)"
echo "[$(TZ=Asia/Tokyo date '+%Y-%m-%d %H:%M:%S')] recovery-nightly: done"
