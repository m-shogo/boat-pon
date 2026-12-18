/** 表示の整形をまとめる。Intl.NumberFormat は作るのが重いので、1 回だけ作って使い回す。 */
const yenFormat = new Intl.NumberFormat("ja-JP");

export const yen = (value: number) => `${yenFormat.format(value)}円`;

/** +1,200円 / -300円 */
export const signedYen = (value: number) => `${value >= 0 ? "+" : "-"}${yenFormat.format(Math.abs(value))}円`;

/** 0.734 → "73.4%"。null は "—"。 */
export const percent = (value: number | null, digits = 1) => (value == null ? "—" : `${(value * 100).toFixed(digits)}%`);

/** "2026-12-05" → "12/5" */
export const monthDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** "2026-12" → "2026年12月" */
export const monthLabel = (month: string) => `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`;

export const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
