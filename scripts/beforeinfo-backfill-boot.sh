#!/bin/bash
# Mac を起動した（ログインした）ときに、直前情報の取りこぼしを埋める（2026-12-15〜。用途: 精度・監査）。
# 21:30 の daily-notify は、電源が切れていた晩には動かない（launchd は電源オフ中に逃した時刻をやり直さない）。
# その晩の分を、次に起動したときに埋める。LINE は送らない（daily-notify をまるごと動かすと日次まとめが二重に届くため、補完だけを動かす）。
# - 起動直後はネットワークを待ってから始める。1 回 300 ページまで（公式のページは 1 枚 約 10 秒なので約 1 時間）。
# - daily-notify の補完と重なったら、後から来た方は何もしない（backfill-beforeinfo.ts のロック）。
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

# 起動直後は名前解決がまだできないことがある
source scripts/lib/wait-for-network.sh
wait_for_network www.boatrace.jp

echo "${LOG_PREFIX} beforeinfo-backfill-boot: 起動時の補完を始める"
run_tsx scripts/backfill-beforeinfo.ts --from 2026-07-01 --limit 300 || echo "${LOG_PREFIX} beforeinfo backfill (boot) skipped or failed"
