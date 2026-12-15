import { DatabaseSync } from "node:sqlite";

/** 直前情報（展示・天候・整備・スタート展示の並び・風向き）の書き出し。締切前に取れた記録は、後から取り直せない。 */
export const BEFOREINFO_TABLES = ["exhibition_data", "race_weather", "race_equipment", "start_exhibition_order", "race_wind_direction"] as const;
export type BeforeinfoLine = { table: string; row: Record<string, string | number | null> };

const serialize = (lines: BeforeinfoLine[]) => lines.map((line) => JSON.stringify(line)).sort().join("\n");
const keyOf = ({ table, row }: BeforeinfoLine) => [table, row.race_id, row.course ?? row.position ?? ""].join("|");
const firstFetchedAt = ({ row }: BeforeinfoLine) => String(row.first_fetched_at ?? row.fetched_at);

export function readBeforeinfoLines(db: DatabaseSync, date: string): BeforeinfoLine[] {
  const prefix = date.replaceAll("-", "");
  return BEFOREINFO_TABLES.flatMap((table) =>
    (db.prepare(`SELECT * FROM ${table} WHERE race_id >= ? AND race_id < ? ORDER BY rowid`).all(`${prefix}-`, `${prefix}.`) as Array<BeforeinfoLine["row"]>)
      .map((row) => ({ table, row: { ...row } })));
}

export function parseBeforeinfoLines(text: string): BeforeinfoLine[] {
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as BeforeinfoLine);
}

/** 空の DB に本番と同じ形の表を作って戻し、全部の列が元と同じになるか（戻せないバックアップは、無いのと同じ）。 */
export function restoresExactly(source: DatabaseSync, lines: BeforeinfoLine[], expected: BeforeinfoLine[], date: string): boolean {
  const restore = new DatabaseSync(":memory:");
  try {
    for (const table of BEFOREINFO_TABLES) {
      restore.exec((source.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string }).sql);
    }
    for (const { table, row } of lines) {
      if (!(BEFOREINFO_TABLES as readonly string[]).includes(table)) return false;
      const columns = Object.keys(row);
      restore.prepare(`INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).run(...columns.map((c) => row[c]));
    }
    return serialize(readBeforeinfoLines(restore, date)) === serialize(expected);
  } catch {
    return false;
  } finally {
    restore.close();
  }
}

/**
 * 前の書き出しを、いまの DB で書き直してよいか。
 * missing: 前にあった行が DB から消えている（書き直さない・失敗として出す）。
 * later: 同じ行の取得時刻が前より遅い（締切後の値で上書きされた疑い。先に取れた記録を残すため書き直さない）。
 */
export function compareWithPrevious(previous: BeforeinfoLine[], current: BeforeinfoLine[]): "same" | "replace" | "missing" | "later" {
  if (serialize(previous) === serialize(current)) return "same";
  const now = new Map(current.map((line) => [keyOf(line), line]));
  if (previous.some((line) => !now.has(keyOf(line)))) return "missing";
  if (previous.some((line) => firstFetchedAt(now.get(keyOf(line))!) > firstFetchedAt(line))) return "later";
  return "replace";
}
