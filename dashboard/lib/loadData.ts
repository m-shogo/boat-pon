import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DashboardData } from "./types";

/**
 * ダッシュボードのデータを読む。Server Component からだけ呼ぶ（node:fs を使うので、ブラウザには送られない）。
 *
 * - data/dashboard.json があれば実データ（本番 DB から scripts/export-dashboard-data.ts で書き出したもの）
 * - 無ければ data/sample.json（架空の数字。公開デモ・CI 用）
 *
 * output: "export" なので、これが動くのは `next build` のときの 1 回だけ。できた HTML に数字が埋め込まれる。
 */
export function loadDashboardData(): DashboardData {
  const dir = join(process.cwd(), "data");
  const real = join(dir, "dashboard.json");
  const path = process.env.DASHBOARD_USE_SAMPLE !== "1" && existsSync(real) ? real : join(dir, "sample.json");
  const data = JSON.parse(readFileSync(path, "utf8")) as DashboardData;
  if (data.schemaVersion !== 1) throw new Error(`${path} の schemaVersion ${String(data.schemaVersion)} には対応していません`);
  return data;
}
