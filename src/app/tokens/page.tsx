"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, Pill } from "@/components/Badges";
import { api, short } from "@/lib/format";

type T = { token: string; name: string; symbol: string; username: string; platform: string; avatarUrl: string | null; tierPct: number; recipient: string; status: string };

export default function Tokens() {
  const [rows, setRows] = useState<T[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<T[]>("/api/tokens").then(setRows).catch((e) => setErr(e.message)); }, []);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl font-extrabold tracking-tight">Profile tokens on Ownd</h1>
      {err && <div className="card bg-bad-soft p-4 text-sm text-bad">{err}</div>}
      {rows && rows.length === 0 && <div className="card p-6 text-sm text-ink-mute">No tokens yet. <Link className="underline" href="/">Tokenize the first profile →</Link></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows?.map((r) => (
          <Link key={r.token} href={`/token/${r.token}`} className="card flex items-center gap-3 p-4 hover:border-accent">
            <Avatar src={r.avatarUrl} alt={r.username} />
            <div className="min-w-0">
              <div className="font-semibold">{r.name} <span className="text-ink-mute">${r.symbol}</span></div>
              <div className="text-xs text-ink-mute">@{r.username} ({r.platform === "pumpfun" ? "pump.fun" : "Fomo"}) · {r.tierPct}% fee → {short(r.recipient)}</div>
            </div>
            <div className="ml-auto flex flex-col items-end gap-1"><Pill tone="warn">Unofficial</Pill>{r.status === "mismatch" && <Pill tone="bad">mismatch</Pill>}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
