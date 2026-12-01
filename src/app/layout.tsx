import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Connect } from "@/components/Connect";

export const metadata: Metadata = {
  title: "Ownd",
  description: "Tokenisasi profil komunitas di atas Montra (Elysium). Creator fee mengalir ke pemilik akun. Tidak resmi.",
};

const net = process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK || "fork";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>
        <Providers>
          {net !== "mainnet" && (
            <div className="bg-warn-soft px-4 py-1.5 text-center text-xs font-medium text-warn">
              Mode {net === "fork" ? "FORK LOKAL (bukan jaringan nyata)" : "TESTNET"} — tidak ada dana nyata yang dipakai.
            </div>
          )}
          <header className="border-b border-paper-line bg-white/80 backdrop-blur">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
              <Link href="/" className="text-lg font-bold tracking-tight">ownd</Link>
              <nav className="flex flex-wrap gap-4 text-sm text-ink-soft">
                <Link href="/" className="hover:text-ink">Explore</Link>
                <Link href="/tokens" className="hover:text-ink">Token</Link>
                <Link href="/claim" className="hover:text-ink">Klaim fee kamu</Link>
                <Link href="/opt-out" className="hover:text-ink">Opt-out</Link>
              </nav>
              <div className="ml-auto"><Connect /></div>
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
          <footer className="border-t border-paper-line">
            <div className="mx-auto max-w-6xl px-4 py-6 text-xs leading-relaxed text-ink-mute">
              Ownd adalah proyek komunitas independen di atas Montra (Elysium). Ownd <b>tidak berafiliasi</b> dengan pump.fun, Fomo, Montra,
              maupun pemilik akun yang profilnya di-tokenize. Setiap token berlabel &quot;Unofficial — dibuat komunitas&quot;. Creator fee setiap token
              dirutekan ke alamat EVM milik akun tersebut, bukan ke pembuat token. Pemilik akun dapat <Link className="underline" href="/opt-out">opt-out</Link>.
              Bukan nasihat keuangan.
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
