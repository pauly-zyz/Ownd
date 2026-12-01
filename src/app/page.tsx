"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, Pill } from "@/components/Badges";
import { api, compact, short } from "@/lib/format";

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
  indexMismatch?: boolean;
}

export default function Explore() {
  const [platform, setPlatform] = useState<"pumpfun" | "fomo">("pumpfun");
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    setLoading(true);
    setErr(null);
    api<{ profiles: Row[]; note?: string }>(`/api/profiles?platform=${platform}&offset=${offset}`)
      .then((d) => {
        setRows(d.profiles);
        setNote(d.note ?? null);
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [platform, offset]);

  const filtered = rows.filter((r) => !q || r.username.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Tokenize top profiles. Fees go to their owners.</h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          Each token represents one profile. Creator fees from every trade flow to <b>that account&apos;s own EVM address</b>, not to whoever
          tokenized it. Only profiles with a verified address can be tokenized, and each profile can have only one token.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-paper-line bg-white p-1 text-sm">
          {(["pumpfun", "fomo"] as const).map((p) => (
            <button key={p} onClick={() => { setPlatform(p); setOffset(0); }} className={`rounded-md px-3 py-1.5 ${platform === p ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>
              {p === "pumpfun" ? "pump.fun" : "Fomo"}
            </button>
          ))}
        </div>
        <input className="input max-w-xs" placeholder="Search handles on this page…" value={q} onChange={(e) => setQ(e.target.value)} />
        {platform === "fomo" && <Link href="/fomo/register" className="btn-primary ml-auto">Register your Fomo profile</Link>}
        <Link href="/tokenize" className={`btn-ghost ${platform === "fomo" ? "" : "ml-auto"}`}>Tokenize by profile address →</Link>
      </div>

      {note && <div className="card border-warn/40 bg-warn-soft p-4 text-sm text-warn">{note}</div>}
      {err && <div className="card border-bad/40 bg-bad-soft p-4 text-sm text-bad">Could not load profiles: {err}</div>}

      {platform === "fomo" && !loading && rows.length === 0 && !err && (
        <div className="card p-6 text-sm text-ink-soft">No Fomo profiles registered yet. Own a Fomo account? <Link className="underline" href="/fomo/register">Register it</Link> so the community can tokenize it with fees routed to your wallet.</div>
      )}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="card h-[118px] animate-pulse" />)}</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((r, i) => (
            <div key={r.profileId} className="card flex flex-col gap-3 p-4">
              <div className="flex items-center gap-3">
                <span className="w-6 text-right text-xs tabular-nums text-ink-mute">{offset + i + 1}</span>
                <Avatar src={r.avatarUrl} alt={r.username} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">@{r.username}</div>
                  <div className="text-xs text-ink-mute">{compact(r.followers)} followers{r.platform === "fomo" && r.pnlUsd != null ? ` · 7d PnL ${r.pnlUsd >= 0 ? "+" : "-"}$${compact(Math.abs(r.pnlUsd))}` : ""}{r.xUsername ? ` · X @${r.xUsername}` : ""}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {r.status === "tokenized" && <Pill tone="accent">Tokenized</Pill>}
                {r.status === "onchain" && <Pill tone="warn">Already has an on-chain token</Pill>}
                {r.status === "available" && <Pill tone="mute">Not tokenized yet</Pill>}
                {r.hasEvm ? <Pill tone="good">EVM {short(r.reportedEvmAddress)}</Pill> : <Pill tone="bad">No EVM address</Pill>}
                {r.platform === "fomo" && (r.registered ? (r.indexMismatch ? <Pill tone="bad">Wallet mismatch</Pill> : <Pill tone="good">Owner registered</Pill>) : <Pill tone="warn">Owner not registered</Pill>)}
              </div>
              <div className="mt-auto">
                {r.status === "tokenized" && r.token ? (
                  <Link href={`/token/${r.token}`} className="btn-ghost w-full">View token</Link>
                ) : r.platform === "fomo" && !r.registered && r.status === "available" ? (
                  <Link href={`/fomo/register?handle=${r.username}`} className="btn-ghost w-full">Is this you? Register to enable</Link>
                ) : r.status === "available" && r.hasEvm && !r.indexMismatch ? (
                  <Link href={`/tokenize/${r.platform}/${r.primaryWallet}`} className="btn-primary w-full">Tokenize</Link>
                ) : (
                  <button className="btn-ghost w-full" disabled>{r.hasEvm ? "Unavailable" : "Cannot be verified"}</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {platform === "pumpfun" && !loading && (
        <div className="flex justify-center gap-2">
          <button className="btn-ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 48))}>← Previous</button>
          <button className="btn-ghost" disabled={rows.length === 0} onClick={() => setOffset(offset + 48)}>Next →</button>
        </div>
      )}
      <p className="text-xs text-ink-mute">pump.fun profile data comes from pump.fun&apos;s public web API (not an official third-party API). Fomo profiles appear once their owners register them. PnL stats are not available from these sources yet.</p>
    </div>
  );
}
