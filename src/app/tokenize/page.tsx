"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function TokenizeLookup() {
  const [v, setV] = useState("");
  const router = useRouter();
  const id = v.trim().replace(/^https?:\/\/(www\.)?pump\.fun\/profile\//, "").replace(/[/?#].*$/, "");
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">Tokenize profil</h1>
      <p className="text-sm text-ink-soft">Tempel alamat Solana / EVM profil pump.fun, atau URL profilnya. Profil Fomo belum bisa di-tokenize (read-only).</p>
      <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); if (id) router.push(`/tokenize/pumpfun/${id}`); }}>
        <label className="label">Alamat atau URL profil pump.fun</label>
        <input className="input" value={v} onChange={(e) => setV(e.target.value)} placeholder="https://pump.fun/profile/… atau 0x…" />
        <button className="btn-primary" disabled={!id}>Lanjut</button>
      </form>
    </div>
  );
}
