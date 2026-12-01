"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, useSignMessage } from "wagmi";
import { Connect } from "@/components/Connect";
import { normalizeFomoHandle } from "@/core/resolver/fomo";
import { api } from "@/lib/format";

type Challenge = { handle: string; address: string; issuedAt: string; indexed: boolean; message: string };

function RegisterForm() {
  const params = useSearchParams();
  const [input, setInput] = useState("");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const handle = normalizeFomoHandle(input);

  useEffect(() => { const h = params.get("handle"); if (h) setInput(h); }, [params]);
  useEffect(() => { setCh(null); }, [address, input]);

  async function start() {
    if (!handle || !address) return;
    setBusy(true); setMsg(null);
    try { setCh(await api<Challenge>(`/api/fomo/register?handle=${encodeURIComponent(handle)}&address=${address}`)); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  }
  async function sign() {
    if (!ch) return;
    setBusy(true); setMsg(null);
    try {
      const signature = await signMessageAsync({ message: ch.message });
      await api("/api/fomo/register", { method: "POST", body: JSON.stringify({ handle: ch.handle, address: ch.address, message: ch.message, signature }) });
      setDone(ch.handle);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message.split("\n")[0] }); } finally { setBusy(false); }
  }

  if (done)
    return (
      <div className="card space-y-3 bg-good-soft p-5 text-sm text-good">
        <p><b>@{done} is registered.</b> Your Fomo profile now appears on Ownd and can be tokenized by anyone, with 100% of the creator fee routed to your wallet.</p>
        <div className="flex gap-2"><Link className="btn-primary" href={`/tokenize/fomo/${done}`}>Open profile</Link><Link className="btn-ghost" href="/">Back to Explore</Link></div>
      </div>
    );

  return (
    <>
      <section className="card space-y-3 p-5 text-sm">
        <h2 className="font-display text-lg font-bold">1. Connect your Fomo account&apos;s EVM wallet</h2>
        <p className="text-ink-soft">Export the EVM private key of your Fomo wallet (Privy) and import it into MetaMask — see the <Link className="underline" href="/claim">claim guide</Link>. The connected address will be the fee recipient.</p>
        <Connect />
      </section>
      <section className="card space-y-3 p-5 text-sm">
        <h2 className="font-display text-lg font-bold">2. Your Fomo handle</h2>
        <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="@handle or https://fomo.family/@handle" />
        {input && !handle && <p className="text-xs text-bad">Handles use 2–32 letters, numbers, _ or .</p>}
        <button className="btn-primary" disabled={!handle || !address || busy} onClick={start}>Create registration message</button>
      </section>
      {ch && (
        <section className="card space-y-3 p-5 text-sm">
          <h2 className="font-display text-lg font-bold">3. Sign</h2>
          <pre className="whitespace-pre-wrap rounded-lg border border-white/5 bg-black/40 p-3 font-mono text-xs text-ink-soft">{ch.message}</pre>
          <p className={`text-xs ${ch.indexed ? "text-good" : "text-warn"}`}>{ch.indexed ? "This wallet matches the EVM wallet the independent index (fomoapi.io) lists for this handle." : "No independent wallet record was found for this handle; the link will be shown as self-attested."}</p>
          <p className="text-xs text-ink-mute">Free signature, no transaction. Valid for 15 minutes. A handle and a wallet can each be registered only once.</p>
          <button className="btn-primary" disabled={busy} onClick={sign}>{busy ? "Signing…" : "Sign & register"}</button>
        </section>
      )}
      {msg && <div className={`card p-4 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>{msg.text}</div>}
    </>
  );
}

export default function FomoRegister() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Register your Fomo profile</h1>
        <p className="text-sm text-ink-soft">
          Fomo has no public API, so Ownd never routes fees to a Fomo address on its own. You — the account owner — sign a message with your Fomo
          account&apos;s EVM wallet; when an independent index (fomoapi.io) lists a wallet for your handle, it must be the same one. After that, anyone can
          tokenize your profile and <b>100% of the creator fee</b> is routed to that wallet.
        </p>
        <p className="text-xs text-ink-mute">Registering is optional; you can also <Link className="underline" href="/opt-out">opt out</Link> instead.</p>
      </div>
      <Suspense fallback={<div className="skeleton h-40" />}><RegisterForm /></Suspense>
    </div>
  );
}
