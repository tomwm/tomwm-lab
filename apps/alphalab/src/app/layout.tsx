import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { RunIndicator } from "./run-indicator";

export const metadata: Metadata = {
  title: "AlphaLab",
  description: "Does AI judgement add investment value beyond quantitative analysis? A simulated-money laboratory.",
};

// Every page reads data that changes daily.
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/explorer", label: "Market explorer" },
  { href: "/strategy", label: "Buffett Quant" },
  { href: "/portfolios", label: "Portfolios" },
  { href: "/ai", label: "AI arms" },
  { href: "/health", label: "Data health" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <div className="min-h-screen flex flex-col">
          <header className="border-b border-border bg-surface">
            <div className="mx-auto max-w-7xl px-4 md:px-6 h-12 flex items-center gap-6 overflow-x-auto">
              <Link href="/" className="font-semibold tracking-tight shrink-0">
                AlphaLab
              </Link>
              <nav className="flex gap-4 text-sm text-muted">
                {NAV.map((n) => (
                  <Link key={n.href} href={n.href} className="hover:text-fg whitespace-nowrap">
                    {n.label}
                  </Link>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-3 shrink-0">
                <RunIndicator />
                <span className="text-xs text-muted hidden xl:inline">Simulated money only</span>
              </div>
            </div>
          </header>
          <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 md:px-6">{children}</main>
        </div>
      </body>
    </html>
  );
}
