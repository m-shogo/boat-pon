import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "boat-pon 成績ダッシュボード",
  description: "ボートレースの確率予測の答え合わせ（仮想の財布・並走記録）を可視化するダッシュボード",
};

/** すべてのページを包む外枠（App Router の決まり: app/layout.tsx は必須）。 */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
