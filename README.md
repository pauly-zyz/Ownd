# Ownd

Launchpad komunitas di atas **Pons v2** di **Robinhood Chain** (L2 Arbitrum Orbit, gas ETH, chainId 4663). Siapa saja bisa men-tokenize profil top pump.fun dan Fomo. Setiap token mewakili satu profil, dan **creator fee mengalir ke alamat EVM milik akun tersebut**, bukan ke orang yang men-tokenize.

> Setiap token adalah token komunitas: metadata on-chain menyatakan token **tidak dibuat atau didukung** oleh pemilik akun. Ownd tidak berafiliasi dengan pump.fun, Fomo, Pons, Robinhood, maupun pemilik akun.

## Status
- **Migrasi ke Pons v2 / Robinhood Chain (2026-12-04)** atas permintaan pemilik. Sebelumnya Ownd berjalan di Montra (Elysium); token lama di sana tetap ada dan fee-nya tetap bisa diklaim langsung di Montra. Tabel DB Montra disimpan sebagai arsip, tidak memblokir launch di Robinhood.
- Produksi (Vercel) berjalan di **mainnet Robinhood Chain**: `NEXT_PUBLIC_NETWORK=mainnet`, `ALLOW_MAINNET=true`, `NEXT_PUBLIC_ALLOW_MAINNET=true`. Diuji end-to-end di fork lokal mainnet (55 cek: launch, trade curve, sweep, klaim, indexer, Fomo, graduasi ke Uniswap v4, trade pool).
- Fomo: tab Explore menampilkan **leaderboard top Fomo** (followers, PnL 7 hari, wallet) dari indeks independen **fomoapi.io** (`FOMOAPI_KEY`, di-cache 3 jam). Fomo sendiri tidak punya API publik. Tokenisasi profil Fomo tetap butuh **registrasi pemilik** di `/fomo/register`: pemilik menandatangani pesan dengan wallet EVM akun Fomo-nya, dan bila indeks punya data wallet untuk handle itu, **wallet penandatangan harus sama** (anti-peniruan). Fee dirutekan ke wallet penandatangan.
- UI web berbahasa Inggris. Label "Unofficial" dihapus atas permintaan pemilik (2026-12-02); diganti chip "Community token" + kalimat non-endorsement.
- Fase 2 (vault klaim, leaderboard, notifikasi, X): belum dikerjakan.

Dokumen: [Laporan Fase 0](docs/phase0-report.md) · [Integrasi Pons v2](docs/pons-integration.md)

## Aturan keras dan penerapannya di kode
| Aturan | Penerapan |
|---|---|
| 1. Penerima harus terverifikasi | `PumpfunResolver.resolve` mewajibkan `canonical_evm_wallet` + round-trip ke `userId` yang sama + EOA (atau EOA dengan delegasi EIP-7702) di Robinhood Chain. `buildTokenParams` menolak jika level ≠ `verified` atau penerima ≠ alamat terverifikasi. Calldata di-decode ulang dan dicek di **server dan klien** sebelum tanda tangan (`assertLaunchRoutesTo`: `creatorFeeRecipient`, pair ETH, config 0, tanpa exemption snipe-tax, tanpa buyback, tier pajak, nilai = launch fee + buy), lalu dicek lagi pada tx yang dikirim (`/api/launch/submit`) dan pada event (`refreshLaunch`/indexer). |
| 2. Satu profil = satu token | Unique index DB `(platform, profile_id)` untuk launch live; indexer mencatat **semua** launch Pons v2 (factory aktif + factory v2 arsip) beserta `creatorFeeRecipient` masing-masing; penerima on-chain yang sama dan token tiruan (nama/ticker = handle, atau gambar = avatar) dihitung "sudah di-tokenize"; launch ditolak saat indexer tertinggal (`PONS_MAX_INDEXER_LAG_BLOCKS`) atau saat masih ada launch yang penerimanya belum terbaca. |
| 3. Tidak terlihat resmi | Tanpa logo/merek; nama/ticker yang memuat "pump.fun"/"fomo" ditolak; deskripsi token selalu diawali "Community token" + "Not created or endorsed by the account owner"; label tampil di setiap halaman token. |
| 4. Tanpa secret di repo | Konfigurasi lewat `.env` (lihat `.env.example`). Tidak ada private key. Skrip fork hanya memakai kunci dev Hardhat yang memang publik. |
| 5. Testnet/fork dulu | `resolveNetwork()` melempar error untuk mainnet kecuali `ALLOW_MAINNET=true`. Default `NEXT_PUBLIC_NETWORK=fork`. |

## Menjalankan (fork lokal mainnet)
Pons v2 **tidak ada di Robinhood testnet**, jadi pengujian memakai fork lokal (chainId 31337) yang membaca state mainnet secara read-only.

```bash
npm install
cp .env.example .env.local
```
```bash
npm run fork            # terminal 1: Hardhat fork di 127.0.0.1:8545
```
```bash
npm run indexer         # terminal 2: indexer (sinkronisasi penuh pertama kali butuh waktu lama)
```
```bash
npm run dev             # terminal 3: http://localhost:3000
```
Di MetaMask, tambahkan jaringan `http://127.0.0.1:8545` dengan chainId `31337` dan simbol ETH. Lalu impor salah satu akun dev Hardhat yang dicetak oleh `npm run fork`; akun-akun ini **hanya** berisi dana di fork.

Untuk pengembangan cepat tanpa sinkronisasi penuh: set `PONS_INDEXER_START_BLOCK` dekat head, atau `PONS_MAX_INDEXER_LAG_BLOCKS=0`. Hati-hati: cara ini mematikan deteksi duplikat on-chain.

## Deploy (Vercel)
Push ke branch produksi otomatis memicu deploy. Perilaku di Vercel:
- Tanpa `NEXT_PUBLIC_NETWORK`, jaringan default **testnet** (fork lokal tidak ada di Vercel). Mainnet tidak pernah jadi default dan tetap butuh `ALLOW_MAINNET=true` + `NEXT_PUBLIC_ALLOW_MAINNET=true`.
- Di testnet, tokenisasi **nonaktif** (Pons v2 tidak ada di testnet). Explore, resolver dan opt-out tetap berjalan.
- Database: set `DATABASE_URL` ke libsql/Turso (`libsql://…`) + `DATABASE_AUTH_TOKEN`. Tanpa itu dipakai `/tmp` (sementara, hilang saat cold start) sehingga data opt-out tidak tersimpan permanen.
- Indexer: `/api/cron/index` dipanggil berulang untuk backfill (batas waktu per panggilan, batch write ke Turso), cron harian sebagai cadangan, dan setiap request tokenize/launch menyusul blok terbaru secara otomatis (`ONDEMAND_CATCHUP_MAX_BLOCKS`). Sinkronisasi penuh alternatif dijalankan dengan `npm run indexer` di mesin yang selalu menyala, memakai `DATABASE_URL` yang sama. `/api/cron/index` (header `Authorization: Bearer $CRON_SECRET`) menjalankan satu putaran terbatas untuk menjaga tetap sinkron.

## Test
```bash
npm test                # unit: resolver, parameter & calldata launch (termasuk fixture launch mainnet asli), event, matematika curve, DB, opt-out
```
```bash
npm run build && npm run test:fork   # E2E di fork: explore → resolve → launch(+buy) → konfirmasi → trade curve → sweep → klaim escrow → indexer → Fomo → graduasi → trade Uniswap v4
```

## Arsitektur
```
src/core/        logika murni (dites)
  chains.ts        definisi Robinhood mainnet/testnet/fork + gerbang mainnet
  branding.ts      label komunitas / non-endorsement, filter merek
  optout.ts        pesan & verifikasi tanda tangan opt-out
  resolver/        pump.fun (terverifikasi) · Fomo (read-only)
  pons/            constants · abis · launch (builder + guard) · events · market (curve quote, pool v4)
src/db/          schema.sql (SQLite/libsql, mudah dipindah ke Postgres) + repo
src/indexer/     launch Pons v2 (semua) + penerima fee · konfirmasi launch Ownd · trade curve/pool & sweep fee token Ownd
src/server/      konfigurasi + service yang dipakai route API
src/app/         Next.js: Explore, Tokenize, Token, Klaim fee, Opt-out, API
scripts/         fork-e2e.ts
```

## Fee di Pons v2
- Fee dasar 1% per trade: 30% ke Pons, **70% ke pemilik profil** (0,70% dari volume). Opsional creator tax 0–10% (default 2%) yang 100% ke pemilik.
- Alur: fee menumpuk di curve/hook → di-*sweep* (relay publik Pons, siapa saja boleh; pemilik juga bisa sweep sendiri) → masuk **escrow** Pons atas nama pemilik → pemilik memanggil `escrow.claim()` dari wallet-nya. Ownd dan launcher tidak pernah menerima creator fee.
- Pemilik bisa memindahkan penerima fee ke wallet lain (`transferCreatorFeeRecipient`). Owner Pons (Safe 2-of-3) juga bisa mengganti penerima, tapi dengan timelock publik 3 hari; halaman token menampilkan peringatan bila ada perubahan tertunda.

## Batasan yang diketahui
- API pump.fun yang dipakai bersifat internal dan tidak terdokumentasi; bisa berubah atau dibatasi. Ownd memakai cache dan rate rendah.
- Banyak wallet Privy memakai delegasi EIP-7702. Di mainnet Robinhood transfer ETH ke wallet seperti itu berhasil (dicek dengan `eth_call`), jadi diterima sebagai penerima. EVM Hardhat lokal belum mendukung opcode delegasinya, sehingga tes fork mengosongkan delegasi khusus di fork sebelum klaim.
- Hanya Pons **v2** yang diindeks (factory aktif + arsip v2). Launch Pons v1 lama tidak masuk deteksi duplikat on-chain.
- RPC publik Robinhood membatasi `eth_getLogs` (10.000 log per panggilan) dan hanya menyimpan state historis beberapa ribu blok; indexer membagi rentang otomatis.
- Statistik PnL belum tersedia dari sumber yang dipakai.
