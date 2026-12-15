/** 日本時間 21:05〜07:29（レースの無い時間。CLAUDE.md 3 章の夜間） */
export function isNightJst(now = new Date()): boolean {
  const jst = new Date(now.getTime() + 9 * 3600_000);
  const minute = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  return minute >= 21 * 60 + 5 || minute < 7 * 60 + 30;
}

export type UnfilledAttempt = { raceId: string; at: string };

/**
 * 公式のページを見ても埋まらなかったレース（中止など）を、毎晩取り直して枠を使い切らないために飛ばす。
 * 12 時間以内に見たもの（同じ晩の 2 回目）と、別の晩に 2 回見て埋まらなかったものを返す。
 */
export function racesToSkip(attempts: UnfilledAttempt[], now = new Date()): Set<string> {
  const nights = new Map<string, Set<string>>();
  const skip = new Set<string>();
  for (const { raceId, at } of attempts) {
    const time = Date.parse(at);
    if (now.getTime() - time < 12 * 3600_000) skip.add(raceId);
    // 日本時間の正午で区切って、夜をまたぐ取得を 1 晩と数える（UTC の 3 時 = 日本時間の正午）
    const night = new Date(time - 3 * 3600_000).toISOString().slice(0, 10);
    const seen = nights.get(raceId) ?? new Set<string>();
    seen.add(night);
    nights.set(raceId, seen);
    if (seen.size >= 2) skip.add(raceId);
  }
  return skip;
}
