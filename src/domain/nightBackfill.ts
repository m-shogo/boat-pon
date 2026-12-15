/** 日本時間 21:05〜07:29（レースの無い時間。CLAUDE.md 3 章の夜間） */
export function isNightJst(now = new Date()): boolean {
  const jst = new Date(now.getTime() + 9 * 3600_000);
  const minute = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  return minute >= 21 * 60 + 5 || minute < 7 * 60 + 30;
}
