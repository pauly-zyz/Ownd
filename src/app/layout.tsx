import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Connect } from "@/components/Connect";

export const metadata: Metadata = {
  title: "Ownd",
  description: "Community profile tokens on Montra (Elysium). Creator fees flow to the account owner. Unofficial.",
};

const net = process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK || "fork";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          {net !== "mainnet" && (
            <div className="bg-warn-soft px-4 py-1.5 text-center text-xs font-medium text-warn">
              {net === "fork" ? "LOCAL FORK mode (not a real network)" : "TESTNET mode"} — no real funds are used.
            </div>
          )}
          <header className="border-b border-paper-line bg-white/80 backdrop-blur">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
              <Link href="/" className="text-lg font-bold tracking-tight">ownd</Link>
              <nav className="flex flex-wrap gap-4 text-sm text-ink-soft">
                <Link href="/" className="hover:text-ink">Explore</Link>
                <Link href="/tokens" className="hover:text-ink">Tokens</Link>
                <Link href="/claim" className="hover:text-ink">Claim your fees</Link>
                <Link href="/fomo/register" className="hover:text-ink">Register Fomo</Link>
                <Link href="/opt-out" className="hover:text-ink">Opt out</Link>
              </nav>
              <div className="ml-auto"><Connect /></div>
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
          <footer className="border-t border-paper-line">
            <div className="mx-auto max-w-6xl px-4 py-6 text-xs leading-relaxed text-ink-mute">
              Ownd is an independent community project built on Montra (Elysium). Ownd is <b>not affiliated</b> with pump.fun, Fomo, Montra,
              or the account owners whose profiles are tokenized. Every token is labelled &quot;Unofficial — community-made&quot;. Each token&apos;s creator fees
              are routed to that account&apos;s own EVM address, not to the token&apos;s creator. Account owners can <Link className="underline" href="/opt-out">opt out</Link>.
              Not financial advice.
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
