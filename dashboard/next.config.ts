import type { NextConfig } from "next";

/**
 * output: "export" で、ビルドすると out/ に素の HTML・CSS・JS ができる（静的書き出し）。
 * サーバーが要らないので、Vercel・GitHub Pages・Cloudflare Pages など、どこにでも無料で置ける。
 * データは JSON ファイルをビルドのときに読むだけなので、DB やサーバーを公開しなくて済む。
 */
const nextConfig: NextConfig = {
  output: "export",
  // GitHub Pages のようにサブパス（/boat-pon/）に置くときは、環境変数で basePath を渡す
  basePath: process.env.DASHBOARD_BASE_PATH || undefined,
};

export default nextConfig;
