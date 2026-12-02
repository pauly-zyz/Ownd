# Ownd

Launchpad komunitas di atas **Montra** (Elysium, L2 ekosistem Hyperliquid, gas HYPE). Siapa saja bisa men-tokenize profil top pump.fun. Setiap token mewakili satu profil, dan **creator fee mengalir ke alamat EVM milik akun tersebut**, bukan ke orang yang men-tokenize.

> Setiap token adalah token komunitas: metadata on-chain menyatakan token **tidak dibuat atau didukung** oleh pemilik akun. Ownd tidak berafiliasi dengan pump.fun, Fomo, Montra, maupun pemilik akun.

## Status
- **Fase 1 (MVP): selesai**, diuji di fork lokal mainnet Elysium. **Produksi (Vercel) berjalan di mainnet Elysium** atas persetujuan eksplisit pemilik (2026-12-01): `NEXT_PUBLIC_NETWORK=mainnet`, `ALLOW_MAINNET=true`.
- Fomo: tab Explore menampilkan **leaderboard top Fomo** (followers, PnL 7 hari, wallet) dari indeks independen **fomoapi.io** (`FOMOAPI_KEY`, di-cache 3 jam). Fomo sendiri tidak punya API publik. Tokenisasi profil Fomo tetap butuh **registrasi pemilik** di `/fomo/register`: pemilik menandatangani pesan dengan wallet EVM akun Fomo-nya, dan bila indeks punya data wallet untuk handle itu, **wallet penandatangan harus sama** (anti-peniruan). Fee dirutekan ke wallet penandatangan.
- UI web berbahasa Inggris. Label "Unofficial" dihapus atas permintaan pemilik (2026-12-02); diganti chip "Community token" + kalimat non-endorsement.
- Fase 2 (vault klaim, leaderboard, notifikasi, X): belum dikerjakan.

Dokumen: [Laporan Fase 0](docs/phase0-report.md) · [Integrasi Montra](docs/montra-integration.md)

## Aturan keras dan penerapannya di kode
| Aturan | Penerapan |
|---|---|
| 1. Penerima harus terverifikasi | `PumpfunResolver.resolve` mewajibkan `canonical_evm_wallet` + round-trip ke `userId` yang sama + EOA di Elysium. `buildLaunchParams` menolak jika level ≠ `verified` atau penerima ≠ alamat terverifikasi. Calldata di-decode ulang dan dicek di **server dan klien** sebelum tanda tangan (`assertCalldataRoutesTo`), lalu dicek lagi pada tx yang dikirim (`/api/launch/submit`) dan pada event (`refreshLaunch`/indexer). |
| 2. Satu profil = satu token | Unique index DB `(platform, profile_id)` untuk launch live; indexer mencatat **semua** launch Montra; penerima on-chain yang sama dan token tiruan (nama/ticker = handle, atau gambar = avatar) dihitung "sudah di-tokenize"; launch ditolak saat indexer tertinggal (`MAX_INDEXER_LAG_BLOCKS`). |
| 3. Tidak terlihat resmi | Tanpa logo/merek; nama/ticker yang memuat "pump.fun"/"fomo" ditolak; deskripsi token selalu diawali "Community token" + "Not created or endorsed by the account owner"; label tampil di setiap halaman token. |
| 4. Tanpa secret di repo | Konfigurasi lewat `.env` (lihat `.env.example`). Tidak ada private key. Skrip fork hanya memakai kunci dev Hardhat yang memang publik. |
| 5. Testnet/fork dulu | `resolveNetwork()` melempar error untuk mainnet kecuali `ALLOW_MAINNET=true`. Default `NEXT_PUBLIC_NETWORK=fork`. |

## Menjalankan (fork lokal mainnet)
Montra **tidak ada di Elysium testnet**, jadi pengujian memakai fork lokal (chainId 31337) yang membaca state mainnet secara read-only.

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
Di MetaMask, tambahkan jaringan `http://127.0.0.1:8545` dengan chainId `31337` dan simbol HYPE. Lalu impor salah satu akun dev Hardhat yang dicetak oleh `npm run fork`; akun-akun ini **hanya** berisi dana di fork.

Untuk pengembangan cepat tanpa sinkronisasi penuh: set `INDEXER_START_BLOCK` dekat head, atau `MAX_INDEXER_LAG_BLOCKS=0`. Hati-hati: cara ini mematikan deteksi duplikat on-chain.

## Testnet (mock Montra)
Karena Montra tidak ada di Elysium testnet, tersedia `contracts/MockMontra.sol`, mock **khusus testnet** dengan antarmuka yang sama (launch, event, klaim). Mock ini tidak punya pool v4, jadi trade tidak tersedia.
```bash
npm run mock:compile && npm run mock:test                 # validasi mock di fork lokal
```
```bash
npm run mock:deploy -- --network testnet                  # butuh DEPLOYER_PRIVATE_KEY (key testnet sekali pakai) di .env.local
```
Lalu set `NEXT_PUBLIC_NETWORK=testnet`, `MONTRA_FACTORY_OVERRIDE` dan `MONTRA_HOOK_OVERRIDE` sesuai output. Skrip menolak deploy ke mainnet.

## Deploy (Vercel)
Push ke branch produksi otomatis memicu deploy. Perilaku di Vercel:
- Tanpa `NEXT_PUBLIC_NETWORK`, jaringan default **testnet** (fork lokal tidak ada di Vercel). Mainnet tidak pernah jadi default dan tetap butuh `ALLOW_MAINNET=true` + `NEXT_PUBLIC_ALLOW_MAINNET=true`.
- Di testnet, tokenisasi **nonaktif** sampai MockMontra di-deploy dan `MONTRA_FACTORY_OVERRIDE`/`MONTRA_HOOK_OVERRIDE` di-set. Explore, resolver, panduan klaim dan opt-out tetap berjalan.
- Database: set `DATABASE_URL` ke libsql/Turso (`libsql://…`) + `DATABASE_AUTH_TOKEN`. Tanpa itu dipakai `/tmp` (sementara, hilang saat cold start) sehingga data opt-out tidak tersimpan permanen.
- Indexer: `/api/cron/index` dipanggil berulang untuk backfill (batas waktu per panggilan, batch write ke Turso), cron harian sebagai cadangan, dan setiap request tokenize/launch menyusul blok terbaru secara otomatis (`ONDEMAND_CATCHUP_MAX_BLOCKS`). Sinkronisasi penuh alternatif dijalankan dengan `npm run indexer` di mesin yang selalu menyala, memakai `DATABASE_URL` yang sama. `/api/cron/index` (header `Authorization: Bearer $CRON_SECRET`) menjalankan satu putaran terbatas untuk menjaga tetap sinkron.

## Test
```bash
npm test                # unit: resolver, parameter launch, event/pool/swap/claim, DB, opt-out
```
```bash
npm run build && npm run test:fork   # E2E di fork: explore → resolve → launch → konfirmasi → trade → klaim → indexer
```

## Arsitektur
```
src/core/        logika murni (dites)
  chains.ts        definisi Elysium mainnet/testnet/fork + gerbang mainnet
  branding.ts      label komunitas / non-endorsement, filter merek
  optout.ts        pesan & verifikasi tanda tangan opt-out
  resolver/        pump.fun (terverifikasi) · Fomo (read-only)
  montra/          constants · launch (builder + guard) · events · registry · pool · swap · claim
src/db/          schema.sql (SQLite/libsql, mudah dipindah ke Postgres) + repo
src/indexer/     launch Montra (semua) · konfirmasi launch Ownd · klaim & swap pool Ownd
src/server/      konfigurasi + service yang dipakai route API
src/app/         Next.js: Explore, Tokenize, Token, Klaim fee, Opt-out, API
scripts/         fork-e2e.ts
```

## Batasan yang diketahui
- ABI Montra hasil reverse-engineering (kontrak tidak terverifikasi). Layout dibuktikan secara byte-for-byte dan lewat fork, tetapi kalau Montra meng-upgrade proxy factory, verifikasi ulang (`npm run test:fork`).
- API pump.fun yang dipakai bersifat internal dan tidak terdokumentasi; bisa berubah atau dibatasi. Ownd memakai cache dan rate rendah.
- Alamat dengan delegasi EIP-7702 dianggap tidak terverifikasi, karena delegasi bisa menolak transfer HYPE saat klaim (kasus ini terbukti di fork).
- Statistik PnL belum tersedia dari sumber yang dipakai.
- Imutabilitas rute fee belum bisa dibuktikan tanpa source code Montra.
