import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Connect } from "@/components/Connect";
import { Logo } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import { IndexerPing } from "@/components/IndexerPing";

export const metadata: Metadata = {
  title: "Ownd — tokenize the traders you believe in",
  description: "Community profile tokens on Pons (Robinhood Chain). Creator fees flow to the account owner, never to the launcher.",
};

const net = process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK || "fork";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <IndexerPing />
          {net !== "mainnet" && (
            <div className="relative z-10 border-b border-warn/15 bg-warn/[0.06] px-4 py-1.5 text-center text-[12px] font-medium text-warn">
              <span className="mr-2 inline-block h-1.5 w-1.5 -translate-y-px rounded-full bg-warn" />
              {net === "fork" ? "Local fork mode — not a real network" : "Testnet mode"} · no real funds are used
            </div>
          )}
          <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-paper/70 backdrop-blur-xl">
            <div className="relative mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
              <Link href="/" aria-label="Ownd home"><Logo /></Link>
              <div className="flex-1 md:flex md:justify-center"><Nav /></div>
              <Connect />
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-10">{children}</main>
          <footer className="border-t border-white/[0.06]">
            <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm md:grid-cols-[1.4fr_1fr_1fr]">
              <div className="space-y-3">
                <Logo />
                <p className="max-w-sm text-xs leading-relaxed text-ink-mute">
                  Ownd is an independent community project built on Pons v2 (Robinhood Chain). It is <b className="text-ink-soft">not affiliated</b> with pump.fun,
                  Fomo, Pons, Robinhood, or the account owners whose profiles are tokenized. Tokens are launched by the community and are not created or endorsed by the account owners.
                  Creator fees are routed to the account&apos;s own EVM address, never to the launcher. Not financial advice.
                </p>
              </div>
              <div className="space-y-2">
                <div className="label">Product</div>
                <Link href="/" className="block text-ink-soft hover:text-ink">Explore</Link>
                <Link href="/tokens" className="block text-ink-soft hover:text-ink">Tokens</Link>
                <Link href="/tokenize" className="block text-ink-soft hover:text-ink">Tokenize a profile</Link>
              </div>
              <div className="space-y-2">
                <div className="label">Account owners</div>
                <Link href="/claim" className="block text-ink-soft hover:text-ink">Claim your fees</Link>
                <Link href="/fomo/register" className="block text-ink-soft hover:text-ink">Register a Fomo profile</Link>
                <Link href="/opt-out" className="block text-ink-soft hover:text-ink">Opt out</Link>
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
