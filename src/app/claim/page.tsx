"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction } from "wagmi";
import type { Chain, Hex } from "viem";
import { Connect } from "@/components/Connect";
import { elysiumMainnet, elysiumTestnet } from "@/core/chains";
import { encodeClaim } from "@/core/montra/claim";
import { appChain } from "@/lib/wagmi";
import { api, hype } from "@/lib/format";

type C = { address: string; hook: `0x${string}`; tokens: { token: string; name: string; symbol: string; username: string; poolId: Hex; claimable: string; claimed: string }[] };

function addChain(c: Chain) {
  const eth = (globalThis as { ethereum?: { request: (a: unknown) => Promise<unknown> } }).ethereum;
  if (!eth) return alert("Wallet (mis. MetaMask) tidak terdeteksi di browser ini.");
  eth.request({
    method: "wallet_addEthereumChain",
    params: [{ chainId: `0x${c.id.toString(16)}`, chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: c.rpcUrls.default.http, blockExplorerUrls: c.blockExplorers ? [c.blockExplorers.default.url] : [] }],
  }).catch((e: Error) => alert(e.message));
}

export default function ClaimGuide() {
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { sendTransactionAsync } = useSendTransaction();
  const [data, setData] = useState<C | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => address && api<C>(`/api/claimable?address=${address}`).then(setData).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, [address]); // eslint-disable-line react-hooks/exhaustive-deps

  async function claim(poolId: Hex) {
    if (!address || !data || !client) return;
    setBusy(poolId); setMsg(null);
    try {
      const r = await client.waitForTransactionReceipt({ hash: await sendTransactionAsync({ to: data.hook, data: encodeClaim(poolId, address), chainId: appChain.id }) });
      setMsg(r.status === "success" ? "Fee berhasil diklaim." : "Klaim gagal.");
      load();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Klaim fee kamu</h1>
        <p className="text-sm text-ink-soft">
          Kalau profil pump.fun/Fomo kamu di-tokenize lewat Ownd, creator fee dari setiap transaksi menumpuk di kontrak Montra atas nama
          <b> alamat EVM wallet akunmu</b> (wallet self-custodial Privy). Hanya alamat itu yang bisa mengklaim. Ownd tidak pernah memegang fee kamu.
        </p>
      </div>

      <div className="card border-bad/30 bg-bad-soft p-4 text-sm text-bad">
        <b>Keamanan:</b> private key = kendali penuh atas dana. Jangan pernah membagikannya ke siapa pun, termasuk ke Ownd. Ownd <b>tidak akan pernah</b> meminta
        private key atau seed phrase. Lakukan export hanya di aplikasi resmi pump.fun/Fomo, dan waspadai situs atau &quot;tool&quot; tiruan.
      </div>

      <Step n={1} title="Export private key wallet EVM dari akunmu">
        <p>pump.fun dan Fomo memakai wallet embedded <b>Privy</b>. Keduanya menyediakan opsi export private key dari pengaturan akun. Lokasi menu bisa berubah, tetapi umumnya:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Buka aplikasi/web resmi, masuk ke akunmu.</li>
          <li>Buka <i>Profil / Settings → Wallet</i> (atau <i>Account → Export</i>).</li>
          <li>Pilih <b>Export private key</b> untuk wallet <b>EVM</b> (bukan Solana). Biasanya perlu konfirmasi email/OTP atau biometrik.</li>
          <li>Pastikan alamat EVM yang ditampilkan <b>sama persis</b> dengan &quot;Penerima creator fee&quot; di halaman token Ownd.</li>
        </ul>
        <p className="text-xs text-ink-mute">Langkah persisnya ditentukan oleh pump.fun/Fomo, bukan Ownd. Kalau ragu, ikuti pusat bantuan resmi platform tersebut.</p>
      </Step>

      <Step n={2} title="Impor ke MetaMask">
        <ul className="list-disc space-y-1 pl-5">
          <li>Buka MetaMask → klik menu akun → <i>Add account or hardware wallet</i> → <i>Import account</i>.</li>
          <li>Tempel private key EVM → <i>Import</i>.</li>
          <li>Cek alamat akun baru = alamat penerima fee.</li>
        </ul>
      </Step>

      <Step n={3} title="Tambahkan jaringan Elysium">
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => addChain(elysiumMainnet)}>Tambah Elysium Mainnet (99901)</button>
          <button className="btn-ghost" onClick={() => addChain(elysiumTestnet)}>Tambah Elysium Testnet (99801)</button>
        </div>
        <div className="mt-2 grid gap-1 text-xs text-ink-mute">
          <div>RPC: <span className="mono">{elysiumMainnet.rpcUrls.default.http[0]}</span> · Gas: HYPE · Explorer: <span className="mono">{elysiumMainnet.blockExplorers!.default.url}</span></div>
          <div>Gas klaim dibayar dengan HYPE di Elysium. Kamu perlu sedikit HYPE di alamat tersebut.</div>
        </div>
      </Step>

      <Step n={4} title="Klaim">
        {!address || chainId !== appChain.id ? (
          <div className="space-y-2"><p>Hubungkan wallet yang baru diimpor.</p><Connect /></div>
        ) : !data ? <p>Memuat…</p> : data.tokens.length === 0 ? (
          <p>Tidak ada token Ownd yang merutekan fee ke <span className="mono">{address}</span>.</p>
        ) : (
          <div className="space-y-2">
            {data.tokens.map((t) => (
              <div key={t.poolId} className="flex flex-wrap items-center gap-3 rounded-lg border border-paper-line p-3">
                <div><Link href={`/token/${t.token}`} className="font-semibold underline">{t.name} (${t.symbol})</Link><div className="text-xs text-ink-mute">@{t.username} · sudah diklaim {hype(t.claimed)} HYPE</div></div>
                <div className="ml-auto text-sm">Siap diklaim: <b>{hype(t.claimable)} HYPE</b></div>
                <button className="btn-primary" disabled={!!busy || BigInt(t.claimable) === 0n} onClick={() => claim(t.poolId)}>{busy === t.poolId ? "Mengklaim…" : "Klaim"}</button>
              </div>
            ))}
          </div>
        )}
        {msg && <p className="mt-2 text-ink-soft">{msg}</p>}
      </Step>

      <p className="text-xs text-ink-mute">Tidak ingin profilmu di-tokenize? <Link href="/opt-out" className="underline">Ajukan opt-out</Link>.</p>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-5 text-sm">
      <h2 className="flex items-center gap-3 font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-xs text-white">{n}</span>{title}</h2>
      {children}
    </section>
  );
}
