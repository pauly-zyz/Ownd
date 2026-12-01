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
      <h1 className="font-display text-4xl font-extrabold tracking-tight">Tokenize a profile</h1>
      <div className="seg">
        {(["pumpfun", "fomo"] as const).map((p) => (
          <button key={p} onClick={() => { setPlatform(p); setV(""); }} className={`seg-btn ${platform === p ? "seg-btn-on" : ""}`}>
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
