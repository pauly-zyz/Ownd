"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Avatar, Pill } from "@/components/Badges";
import { api, compact, eth, short } from "@/lib/format";

interface Row {
  platform: "pumpfun" | "fomo";
  profileId: string;
  username: string;
  avatarUrl: string | null;
  followers: number | null;
  xUsername: string | null;
  primaryWallet: string | null;
  reportedEvmAddress: string | null;
  status: "tokenized" | "onchain" | "available";
  token: string | null;
  hasEvm: boolean;
  pnlUsd?: number | null;
  registered?: boolean;
  indexVerified?: boolean;
  indexEvidence?: string | null;
  indexMismatch?: boolean;
}
type Stats = { tokens: number; fomoRegistered: number; feesSweptWei: string };

export default function Home() {
  const [platform, setPlatform] = useState<"pumpfun" | "fomo">("pumpfun");
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [hero, setHero] = useState<Row[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(12);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    api<Stats>("/api/stats").then(setStats).catch(() => undefined);
  }, []);

  useEffect(() => {
    setLoading(true);
    setErr(null);
    api<{ profiles: Row[]; note?: string }>(`/api/profiles?platform=${platform}&offset=${offset}`)
      .then((d) => {
        setRows(d.profiles);
        setNote(d.note ?? null);
        if (platform === "pumpfun" && offset === 0) setHero(d.profiles.slice(0, 12));
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [platform, offset]);

  const filtered = useMemo(() => rows.filter((r) => !q || r.username.toLowerCase().includes(q.toLowerCase())), [rows, q]);

  return (
    <div className="space-y-24">
      {/* ---------------- HERO ---------------- */}
      <section className="grid items-center gap-12 pt-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="animate-fadeup space-y-7">
          <span className="inline-flex items-center gap-2 rounded-full border border-paper-line bg-white/[0.03] px-3 py-1 text-xs text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-gradient-to-r from-accent to-accent-hot shadow-[0_0_10px_#7cf2b6]" />
            Built on Pons v2 · Robinhood Chain · Uniswap v4
          </span>
          <h1 className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Own the <span className="gradient-text">traders</span> you believe in.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-ink-soft">
            Tokenize top pump.fun and Fomo profiles. Every trade pays a creator fee straight to the <b className="text-ink">account owner&apos;s own wallet</b> — never to whoever launched it.
          </p>
          <div className="flex flex-wrap gap-3">
            <a href="#explore" className="btn-primary px-6 py-3 text-base">Explore profiles</a>
            <Link href="/fomo/register" className="btn-ghost px-6 py-3 text-base">I&apos;m a trader →</Link>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-ink-mute">
            <span className="flex items-center gap-1.5"><Check /> Verified recipient or no launch</span>
            <span className="flex items-center gap-1.5"><Check /> One profile = one token</span>
            <span className="flex items-center gap-1.5"><Check /> Owners can opt out</span>
          </div>
        </div>

        <HeroCards rows={hero} />
      </section>

      {/* ---------------- STATS ---------------- */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Profiles indexed" value={hero.length ? `${compact(48 + (stats?.fomoRegistered ?? 0))}+` : "—"} sub="pump.fun + Fomo" />
        <StatTile label="Tokens launched" value={stats ? String(stats.tokens) : "—"} sub="through Ownd" />
        <StatTile label="Fees paid to owners" value={stats ? `${eth(stats.feesSweptWei, 4)} ETH` : "—"} sub="credited by Pons" />
        <StatTile label="Creator fee to launcher" value="0%" sub="always to the owner" accent />
      </section>

      {/* ---------------- HOW IT WORKS ---------------- */}
      <section className="space-y-8">
        <div className="max-w-2xl space-y-2">
          <div className="label text-accent">How it works</div>
          <h2 className="section-title">A token for a trader. The fees for the trader.</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Step n="01" title="Pick a profile" body="Browse top pump.fun traders and Fomo profiles. Ownd resolves the account's own EVM wallet and shows exactly how it was verified." icon={<IconSearch />} />
          <Step n="02" title="Launch on Pons" body="Pick a creator tax (0–10% on top of the 1% base fee) and sign one transaction. The token trades on a bonding curve, then graduates to a locked Uniswap v4 pool." icon={<IconBolt />} />
          <Step n="03" title="Owner gets paid" body="Every buy and sell earns ETH for the account owner: 0.7% plus the creator tax. Only their wallet can claim it — Ownd never touches the fees." icon={<IconCoin />} />
        </div>
      </section>

      {/* ---------------- EXPLORE ---------------- */}
      <section id="explore" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="label text-accent">Explore</div>
            <h2 className="section-title">Top profiles</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg">
              {(["pumpfun", "fomo"] as const).map((p) => (
                <button key={p} onClick={() => { setPlatform(p); setOffset(0); setQ(""); setShown(12); }} className={`seg-btn ${platform === p ? "seg-btn-on" : ""}`}>
                  {p === "pumpfun" ? "pump.fun" : "Fomo"}
                </button>
              ))}
            </div>
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input className="input w-56 pl-9" placeholder="Search handle…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Link href="/tokenize" className="btn-ghost">By address →</Link>
          </div>
        </div>

        {note && (
          <div className="flex items-start gap-3 rounded-2xl border border-paper-line bg-white/[0.02] p-4 text-sm text-ink-soft">
            <span className="mt-0.5 text-accent"><IconInfo /></span>
            <span>{note} {platform === "fomo" && <Link className="font-semibold text-accent hover:underline" href="/fomo/register">Register your Fomo profile →</Link>}</span>
          </div>
        )}
        {err && <div className="rounded-2xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">Could not load profiles: {err}</div>}
        {platform === "fomo" && !loading && rows.length === 0 && !err && (
          <div className="card p-8 text-center text-sm text-ink-soft">No Fomo profiles yet. <Link className="font-semibold text-accent" href="/fomo/register">Register yours</Link> so the community can tokenize it.</div>
        )}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="skeleton h-[188px]" />)}</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(q ? filtered : filtered.slice(0, shown)).map((r, i) => <ProfileCard key={r.profileId} r={r} rank={offset + rows.indexOf(r) + 1} />)}
          </div>
        )}

        {!loading && !q && filtered.length > shown && (
          <div className="flex justify-center"><button className="btn-ghost px-6" onClick={() => setShown(shown + 12)}>Show more ({filtered.length - shown})</button></div>
        )}
        {!loading && (
          <div className="flex items-center justify-between gap-4 pt-2">
            <p className="text-xs text-ink-mute">
              {platform === "pumpfun" ? "Data from pump.fun's public web API." : "Data from fomoapi.io, an independent index."} PnL shown where the source provides it.
            </p>
            {platform === "pumpfun" && (
              <div className="flex gap-2">
                <button className="btn-ghost" disabled={offset === 0} onClick={() => { setOffset(Math.max(0, offset - 48)); setShown(12); }}>← Prev</button>
                <button className="btn-ghost" disabled={rows.length === 0} onClick={() => { setOffset(offset + 48); setShown(12); }}>Next →</button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ---------------- CTA ---------------- */}
      <section className="relative overflow-hidden rounded-3xl border border-paper-line bg-gradient-to-br from-accent/15 via-paper-card to-accent-hot/15 p-10 sm:p-14">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-accent-hot/25 blur-3xl" />
        <div className="relative grid items-center gap-8 md:grid-cols-[1.4fr_1fr]">
          <div className="space-y-3">
            <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Is your profile already a token?</h2>
            <p className="max-w-lg text-ink-soft">Fees may be waiting for you. Connect your pump.fun or Fomo wallet and claim them — or opt out anytime.</p>
          </div>
          <div className="flex flex-wrap gap-3 md:justify-end">
            <Link href="/claim" className="btn-primary px-6 py-3 text-base">Claim your fees</Link>
            <Link href="/opt-out" className="btn-ghost px-6 py-3 text-base">Opt out</Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function HeroCards({ rows }: { rows: Row[] }) {
  const top = rows.slice(0, 3);
  return (
    <div className="relative mx-auto h-[400px] w-full max-w-md">
      <div className="absolute inset-0 -z-10 rounded-full bg-gradient-to-br from-accent/25 to-accent-hot/25 blur-3xl" />
      {top.length === 0
        ? [0, 1, 2].map((i) => <div key={i} className="skeleton absolute h-[150px] w-[88%]" style={{ top: i * 115, left: i % 2 ? "12%" : 0 }} />)
        : top.map((r, i) => (
            <div key={r.profileId} className="card absolute w-[88%] animate-floaty p-5" style={{ top: i * 118, left: i % 2 ? "12%" : 0, animationDelay: `${i * 0.8}s`, zIndex: 3 - i }}>
              <div className="flex items-center gap-3">
                <Avatar src={r.avatarUrl} alt={r.username} size={46} ring />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-lg font-bold">@{r.username}</div>
                  <div className="text-xs text-ink-mute">{compact(r.followers)} followers · pump.fun</div>
                </div>
                <span className="rounded-lg bg-white/5 px-2 py-1 font-mono text-[11px] text-ink-soft">#{i + 1}</span>
              </div>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-white/5 bg-black/30 px-3 py-2 text-xs">
                <span className="text-ink-mute">Creator fee →</span>
                <span className="font-mono text-good">{short(r.reportedEvmAddress)}</span>
              </div>
            </div>
          ))}
    </div>
  );
}

function ProfileCard({ r, rank }: { r: Row; rank: number }) {
  const pnl = r.platform === "fomo" && r.pnlUsd != null ? r.pnlUsd : null;
  return (
    <div className="card card-hover group flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <Avatar src={r.avatarUrl} alt={r.username} size={48} ring={rank <= 3} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[17px] font-bold">@{r.username}</div>
          <div className="truncate text-xs text-ink-mute">{r.xUsername ? `X @${r.xUsername}` : r.platform === "pumpfun" ? "pump.fun" : "Fomo"}</div>
        </div>
        <span className={`font-mono text-xs ${rank <= 3 ? "gradient-text font-bold" : "text-ink-mute"}`}>#{rank}</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric label="Followers" value={compact(r.followers)} />
        {pnl != null ? (
          <Metric label="7d PnL" value={`${pnl >= 0 ? "+" : "-"}$${compact(Math.abs(pnl))}`} tone={pnl >= 0 ? "good" : "bad"} />
        ) : (
          <Metric label="Fee wallet" value={r.hasEvm ? short(r.reportedEvmAddress) : "none"} tone={r.hasEvm ? undefined : "bad"} mono />
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {r.status === "tokenized" && <Pill tone="accent">● Tokenized</Pill>}
        {r.status === "onchain" && <Pill tone="warn">Has on-chain token</Pill>}
        {r.status === "available" && <Pill>Not tokenized</Pill>}
        {r.platform === "fomo" && (r.registered ? (r.indexMismatch ? <Pill tone="bad">Wallet mismatch</Pill> : <Pill tone="good">✓ Owner registered</Pill>) : r.indexVerified ? (r.indexEvidence === "holdings" ? <Pill tone="accent">Wallet matched on-chain</Pill> : <Pill tone="warn">Wallet from Fomo data</Pill>) : <Pill tone="warn">No wallet yet</Pill>)}
        {r.platform === "pumpfun" && !r.hasEvm && <Pill tone="bad">No EVM wallet</Pill>}
      </div>

      <div className="mt-auto">
        {r.status === "tokenized" && r.token ? (
          <Link href={`/token/${r.token}`} className="btn-ghost w-full">View token →</Link>
        ) : r.platform === "fomo" && !r.registered && !r.indexVerified && r.status === "available" ? (
          <Link href={`/fomo/register?handle=${r.username}`} className="btn-ghost w-full">Is this you? Register</Link>
        ) : r.status === "available" && r.hasEvm && !r.indexMismatch ? (
          <Link href={`/tokenize/${r.platform}/${r.primaryWallet}`} className="btn-soft w-full">Tokenize →</Link>
        ) : (
          <button className="btn-ghost w-full" disabled>{r.hasEvm ? "Unavailable" : "Can't be verified"}</button>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, tone, mono }: { label: string; value: string; tone?: "good" | "bad"; mono?: boolean }) {
  return (
    <div className="rounded-xl border border-white/5 bg-black/25 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-mute">{label}</div>
      <div className={`mt-0.5 truncate text-sm font-semibold ${mono ? "font-mono text-[12.5px]" : ""} ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
    </div>
  );
}

function StatTile({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="card p-5">
      <div className="label">{label}</div>
      <div className={`font-display text-3xl font-extrabold tracking-tight ${accent ? "gradient-text" : ""}`}>{value}</div>
      <div className="mt-1 text-xs text-ink-mute">{sub}</div>
    </div>
  );
}

function Step({ n, title, body, icon }: { n: string; title: string; body: string; icon: React.ReactNode }) {
  return (
    <div className="card card-hover space-y-4 p-6">
      <div className="flex items-center justify-between">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-accent/20 to-accent-hot/20 text-accent ring-1 ring-accent/30">{icon}</span>
        <span className="font-mono text-xs text-ink-mute">{n}</span>
      </div>
      <h3 className="font-display text-xl font-bold">{title}</h3>
      <p className="text-sm leading-relaxed text-ink-soft">{body}</p>
    </div>
  );
}

const Check = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4ade9a" strokeWidth="3"><path d="m5 12 5 5L20 7" /></svg>;
const IconSearch = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
const IconBolt = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg>;
const IconCoin = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M14.5 9.5c-.4-.9-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2.1-.6-2.5-1.5M12 6v2m0 8v2" /></svg>;
const IconInfo = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg>;
