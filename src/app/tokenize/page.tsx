"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { normalizeFomoHandle } from "@/core/resolver/fomo";

export default function TokenizeLookup() {
  const [platform, setPlatform] = useState<"pumpfun" | "fomo">("pumpfun");
  const [v, setV] = useState("");
  const router = useRouter();
  const id =
    platform === "pumpfun"
      ? v.trim().replace(/^https?:\/\/(www\.)?pump\.fun\/profile\//, "").replace(/[/?#].*$/, "")
      : normalizeFomoHandle(v) ?? "";
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">Tokenize a profile</h1>
      <div className="inline-flex rounded-lg border border-paper-line bg-white p-1 text-sm">
        {(["pumpfun", "fomo"] as const).map((p) => (
          <button key={p} onClick={() => { setPlatform(p); setV(""); }} className={`rounded-md px-3 py-1.5 ${platform === p ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>
            {p === "pumpfun" ? "pump.fun" : "Fomo"}
          </button>
        ))}
      </div>
      <p className="text-sm text-ink-soft">
        {platform === "pumpfun"
          ? "Paste a pump.fun profile's Solana / EVM address or its profile URL."
          : "Enter a Fomo handle. Only Fomo profiles registered by their owner can be tokenized."}
      </p>
      <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); if (id) router.push(`/tokenize/${platform}/${id}`); }}>
        <label className="label">{platform === "pumpfun" ? "pump.fun address or profile URL" : "Fomo handle"}</label>
        <input className="input" value={v} onChange={(e) => setV(e.target.value)} placeholder={platform === "pumpfun" ? "https://pump.fun/profile/… or 0x…" : "@handle"} />
        <button className="btn-primary" disabled={!id}>Continue</button>
      </form>
      {platform === "fomo" && <p className="text-xs text-ink-mute">Own a Fomo account? <Link className="underline" href="/fomo/register">Register your profile</Link>.</p>}
    </div>
  );
}
