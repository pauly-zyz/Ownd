"use client";
import { useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import { Connect } from "@/components/Connect";
import { api } from "@/lib/format";

type Challenge = { profileId: string; username: string; address: string; issuedAt: string; message: string };

export default function OptOut() {
  const [input, setInput] = useState("");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const id = input.trim().replace(/^https?:\/\/(www\.)?pump\.fun\/profile\//, "").replace(/[/?#].*$/, "");

  async function start() {
    setBusy(true); setMsg(null);
    try { setCh(await api<Challenge>(`/api/optout?platform=pumpfun&id=${encodeURIComponent(id)}`)); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  }
  async function sign() {
    if (!ch) return;
    setBusy(true); setMsg(null);
    try {
      if (!address || address.toLowerCase() !== ch.address.toLowerCase()) throw new Error(`Hubungkan wallet ${ch.address} (alamat EVM akunmu) untuk menandatangani.`);
      const signature = await signMessageAsync({ message: ch.message });
      await api("/api/optout", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id, message: ch.message, signature }) });
      setMsg({ ok: true, text: "Opt-out tercatat. Token profilmu disembunyikan dari Ownd, dan profilmu tidak bisa di-tokenize lagi lewat Ownd." });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message.split("\n")[0] }); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Opt-out</h1>
        <p className="text-sm text-ink-soft">
          Pemilik akun bisa meminta Ownd menyembunyikan token profilnya dan menolak tokenisasi baru. Kepemilikan dibuktikan dengan
          <b> tanda tangan pesan</b> (gratis, tanpa transaksi) dari alamat EVM akun pump.fun-mu. Catatan: token yang sudah ada di blockchain
          tetap ada dan fee tetap mengalir ke alamatmu; Ownd hanya berhenti menampilkannya.
        </p>
      </div>
      <div className="card space-y-3 p-5">
        <label className="label">Alamat Solana / EVM atau URL profil pump.fun</label>
        <input className="input" value={input} onChange={(e) => { setInput(e.target.value); setCh(null); }} placeholder="https://pump.fun/profile/…" />
        <button className="btn-primary" disabled={!id || busy} onClick={start}>Buat pesan verifikasi</button>
      </div>
      {ch && (
        <div className="card space-y-3 p-5 text-sm">
          <p>Profil <b>@{ch.username}</b> · alamat EVM <span className="mono">{ch.address}</span></p>
          <pre className="whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs">{ch.message}</pre>
          <p className="text-xs text-ink-mute">Pesan berlaku 15 menit. Belum punya akses ke wallet ini? Lihat panduan di halaman Klaim untuk mengekspornya ke MetaMask.</p>
          {!address ? <Connect /> : <button className="btn-primary" disabled={busy} onClick={sign}>Tanda tangani & kirim</button>}
        </div>
      )}
      {msg && <div className={`card p-4 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{msg.text}</div>}
    </div>
  );
}
