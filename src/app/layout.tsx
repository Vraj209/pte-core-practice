import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "@fontsource-variable/dm-sans/standard.css";
import "@fontsource-variable/source-serif-4/standard.css";
import "@fontsource-variable/source-serif-4/standard-italic.css";
import "./globals.css";
import "./session.css";
import "./account.css";
import "./insights.css";

export const metadata: Metadata = {
  title: "PTE Core · Practice",
  description:
    "Practise listening, reading, speaking and writing. Review every attempt and revisit missed questions.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
