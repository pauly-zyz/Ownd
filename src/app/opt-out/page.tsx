"use client";
import { useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import { Connect } from "@/components/Connect";
import { normalizeFomoHandle } from "@/core/resolver/fomo";
import { api } from "@/lib/format";

type Challenge = { profileId: string; username: string; address: string; issuedAt: string; message: string };

export default function OptOut() {
  const [platform, setPlatform] = useState<"pumpfun" | "fomo">("pumpfun");
  const [input, setInput] = useState("");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const id = platform === "pumpfun" ? input.trim().replace(/^https?:\/\/(www\.)?pump\.fun\/profile\//, "").replace(/[/?#].*$/, "") : normalizeFomoHandle(input) ?? "";

  async function start() {
    setBusy(true); setMsg(null);
    try { setCh(await api<Challenge>(`/api/optout?platform=${platform}&id=${encodeURIComponent(id)}`)); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  }
  async function sign() {
    if (!ch) return;
    setBusy(true); setMsg(null);
    try {
      if (!address || address.toLowerCase() !== ch.address.toLowerCase()) throw new Error(`Connect wallet ${ch.address} (your account's EVM address) to sign.`);
      const signature = await signMessageAsync({ message: ch.message });
      await api("/api/optout", { method: "POST", body: JSON.stringify({ platform, id, message: ch.message, signature }) });
      setMsg({ ok: true, text: "Opt-out recorded. Your profile token is hidden on Ownd and your profile can no longer be tokenized through Ownd." });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message.split("\n")[0] }); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Opt out</h1>
        <p className="text-sm text-ink-soft">
          Account owners can ask Ownd to hide their profile token and refuse new tokenization. Ownership is proven with a
          <b> signed message</b> (free, no transaction) from your account&apos;s EVM address. Note: a token that already exists on-chain
          stays on-chain and its fees keep flowing to your address; Ownd simply stops showing it.
        </p>
      </div>
      <div className="card space-y-3 p-5">
        <div className="inline-flex rounded-lg border border-paper-line bg-white p-1 text-sm">
          {(["pumpfun", "fomo"] as const).map((p) => (
            <button key={p} onClick={() => { setPlatform(p); setInput(""); setCh(null); }} className={`rounded-md px-3 py-1.5 ${platform === p ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>
              {p === "pumpfun" ? "pump.fun" : "Fomo"}
            </button>
          ))}
        </div>
        <label className="label">{platform === "pumpfun" ? "pump.fun Solana / EVM address or profile URL" : "Registered Fomo handle"}</label>
        <input className="input" value={input} onChange={(e) => { setInput(e.target.value); setCh(null); }} placeholder={platform === "pumpfun" ? "https://pump.fun/profile/…" : "@handle"} />
        <button className="btn-primary" disabled={!id || busy} onClick={start}>Create verification message</button>
      </div>
      {ch && (
        <div className="card space-y-3 p-5 text-sm">
          <p>Profile <b>@{ch.username}</b> · EVM address <span className="mono">{ch.address}</span></p>
          <pre className="whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs">{ch.message}</pre>
          <p className="text-xs text-ink-mute">The message is valid for 15 minutes. No access to this wallet yet? See the Claim page guide to export it into MetaMask.</p>
          {!address ? <Connect /> : <button className="btn-primary" disabled={busy} onClick={sign}>Sign & submit</button>}
        </div>
      )}
      {msg && <div className={`card p-4 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{msg.text}</div>}
    </div>
  );
}
