# Ownd — Laporan Fase 0 (Investigasi)

> **Catatan (2026-12-04):** laporan ini dari era Montra/Elysium. Ownd sudah dimigrasi ke Pons v2 di Robinhood Chain — lihat [Integrasi Pons v2](pons-integration.md).

Tanggal: 2026-12-01 · Status: **menunggu persetujuan** · Belum ada kode aplikasi.

Semua temuan on-chain di bawah dibaca langsung dari RPC resmi Kinetiq (`eth_getCode`, `eth_getLogs`, `eth_getTransaction`), tanpa satu pun transaksi yang dikirim. Label: **[Terverifikasi]** = dicek langsung di chain atau API; **[Inferensi]** = disimpulkan dari pola data; **[Belum]** = belum bisa dicek.

---

## 0. Ringkasan untuk keputusan

| # | Pertanyaan | Jawaban singkat |
|---|---|---|
| 1 | ABI Montra tersedia? | **Tidak.** Kontrak inti Montra **belum terverifikasi** di explorer Elysium. Fungsi launch saya reverse dari ±120 transaksi launch nyata. |
| 2 | Bisa launch dengan penerima fee ≠ pemanggil? | **Ya** [Terverifikasi]. Parameter `recipients: address[]` + `bps: uint256[]`. Ratusan launch nyata memakai penerima yang berbeda dari pengirim. |
| 3 | Resolver alamat pump.fun? | **Kuat.** API pump.fun mengembalikan `canonical_evm_wallet` per profil [Terverifikasi]. |
| 3 | Resolver alamat Fomo? | **Lemah.** Tidak ada API resmi yang ditemukan; yang ada hanya API pihak ketiga tidak resmi. |
| ⚠ | Montra di testnet? | **Tidak ada.** Ini konflik dengan aturan #5, lihat §5. |
| ⚠ | Fakta yang perlu dikoreksi | Registry **tidak** memancarkan `TokenLaunched`; event itu dipancarkan oleh **factory**. Lihat §1. |

---

## 1. Jaringan & kontrak

### Elysium [Terverifikasi]
| | Mainnet | Testnet |
|---|---|---|
| Chain ID | `99901` (`eth_chainId` = `0x1863d`) ✅ | `99801` (`0x185d9`) ✅ |
| RPC resmi Kinetiq | `https://rpc.elysium.kinetiq.xyz` | `https://testnet-rpc.elysium.kinetiq.xyz` |
| Explorer resmi | `https://elysium.kinetiq.xyz/explorer` (API gaya Etherscan/Blockscout di `/explorer/api`) | `https://elysium.kinetiq.xyz/testnet-explorer` [Belum dicek] |

Catatan: `elysiumexplore.com`, `elysiumtek…` dan sejenisnya adalah explorer **pihak ketiga** dan tidak dipakai.

### Koreksi fakta: registry ≠ launcher
`0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7` memang ada di mainnet, tetapi isinya adalah **registry alamat** (Ownable2Step) yang memetakan `bytes32 name → address`. Sepanjang sejarahnya registry ini hanya memancarkan 22 event, semuanya event konfigurasi dan kepemilikan. **`TokenLaunched` tidak dipancarkan oleh registry.**

Isi registry saat ini (dibaca dari event `9ef0e8c8…`):

| Key | Alamat | Catatan |
|---|---|---|
| `factory` | `0x38d3ef3a06d18fa3286fb5deafe611be725fcd15` | **Launcher.** Proxy ERC-1967 → impl `0x54b5b72311fa360cd827ccaf2835bfba44f63840`. Memancarkan event launch. |
| `poolManager` / `custodian` | `0xe2e105d3f7209a9da11f83ccf3e7398a753823f1` | Uniswap v4 PoolManager |
| (hook) | `0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec` | Hook Montra (`hooks` di event `Initialize`) |
| `router` | `0xc6e9a8e1a99023b67067b8a3605403b8d7b3a157` | |
| `universalRouter` | `0xa13f7611115752deb2b13813bdde16a5073e4b45` | |
| `permit2` | `0x000000000022d473030f116ddee9f6b43ac78ba3` | Permit2 kanonik |
| `quoter` | `0x379f556c5a748bd7cc9baf0f7a344094ac1814f5` | |
| `positionManager` | `0x1d1c51b9d07fd27d36412a2b66cc23d19eb3e518` | |
| `lens` | `0xb4c202910c40c3a83f6c55683460790aaec487d4` | Kemungkinan view helper untuk harga dan fee |
| `feeMarket` | `0xdbb80c888f5653b24918711fa72c03f049289dd7` | Kemungkinan penyimpan preset fee |
| `protocolVault`, `quoteRegistry`, `routeFiller`, `buybackFiller`, `gatewayRouter`, `saffronFactory` | lihat on-chain | |
| `montra` | `0x063f7cc5339f92a5fd7baf3d22233044fda1f327` | Token MONTRA (clone EIP-1167), bukan launcher |

**Implikasi:** Ownd harus membaca alamat `factory` dan kontrak lain **dari registry saat runtime** (atau saat startup), bukan meng-hardcode-nya, karena pemilik registry bisa mengganti entri.

### Event launch (dari factory) [Terverifikasi topic, Inferensi nama field]
- topic0: `0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f`
- `topic1 = token`, `topic2 = creator (msg.sender)`, `topic3 = poolId (bytes32)`
- data: `configId, quoteToken, ?, totalSupply (1e27), tick awal, feeRecipient, ?, initialBuyHype, tokensOut`
- Nama string event belum bisa dipastikan karena tidak ada ABI. Kalau kamu menyebutnya `TokenLaunched`, saya anggap itu namanya, tetapi indexer akan mencocokkan via topic0 di atas.

---

## 2. Fungsi launch (hasil reverse-engineering)

Fungsi: selector `0x579ba2d5` di factory, payable, satu argumen tuple. Struktur di bawah berhasil men-decode **74/74** sampel launch langsung tanpa error.

```solidity
struct LaunchParams {           // nama field = tebakan saya
  string   name;
  string   symbol;
  bytes    metadataURI;         // mis. "ipfs://…json"; boleh kosong
  Meta     meta;                // { string image; string description; string[5] socials }
  uint256  configId;            // preset (tier fee + opsi lain), lihat di bawah
  uint256  totalSupply;         // selalu 1_000_000_000e18 di sampel
  bytes32  salt;                // kemungkinan untuk alamat token vanity/CREATE2
  address[] recipients;         // PENERIMA CREATOR FEE
  uint256[] bps;                // bagian tiap penerima, total 10000
  uint256  initialBuyHype;      // == msg.value di semua sampel
  uint256  minTokensOut;        // proteksi slippage initial buy
  uint256  _r0, _r1, _r2, _r3;  // selalu 0 di sampel
}
```

**Bukti penerima pihak ketiga** (60 launch terakhir yang di-decode):
- `recipients` kosong → feeRecipient di event = `msg.sender` (17/17).
- `recipients = [X]` → feeRecipient = `X` (41/42), termasuk banyak kasus `X ≠ msg.sender`.
- Satu alamat `0x00e476d08c3dff70557e4df9b74e28a0c5580000` (tanpa kode) dipakai sebagai penerima oleh banyak pengirim berbeda, semuanya untuk token bergambar `images.pump.fun`. **Indikasi kuat sudah ada pihak lain yang mem-port token pump.fun ke Montra** dengan penerima bersama. Ini relevan untuk aturan #2 (deteksi duplikat).

**Biaya launch:** di semua sampel `msg.value == initialBuyHype`, jadi **tidak terlihat biaya launch terpisah** selain gas [Inferensi]. Launch dengan `value = 0` juga berhasil.

**Tier fee** (dari event hook `cd27852b…`, satuan 1e6 = 100%) [Terverifikasi pada sampel]:

| totalFee | Montra | Contoh `configId` |
|---|---|---|
| 10000 (1%) | 4000 (0,4%) | 0, 15, 526 |
| 20000 (2%) | 4000 | 1, 11, 26, 527 |
| 30000 (3%) | 4000 | 2, 22, 27 |
| 50000 (5%) | 4000 | 544 |
| 100000 (10%) | 4000 | 4 |

Tier 1/2/3/5/10% dan potongan 0,4% **cocok** dengan fakta yang kamu berikan. Hook juga menyimpan field lain (`0xbb8`/`0x1388`/`0x3e8`/`0x2710`, kemungkinan "LP slice" atau ambang tertentu) serta parameter yang tampaknya anti-snipe (`0xf1b30` + durasi 10/30/60/300). Artinya **`configId` adalah ID preset**, bukan tier fee langsung:
- ID 0–4 tampaknya preset dasar (tanpa anti-snipe) dengan quote HYPE.
- ID ≥ 512 memakai **MONTRA sebagai quote token**, bukan HYPE.

Untuk Ownd, rencananya **hanya memakai preset dasar 0, 1, 2, 4 (1/2/3/10%) dengan quote HYPE**. Preset 5% HYPE-quote **belum saya temukan** di sampel; satu-satunya preset 5% yang terlihat (544) memakai quote MONTRA. Perlu dikonfirmasi lewat getter di `feeMarket` atau ke tim Montra.

**Imutabilitas rute fee:** belum bisa saya buktikan tanpa source code [Belum]. Saya tidak menemukan event perubahan penerima, tetapi itu bukan bukti.

### Risiko utama §2
Kita akan memanggil kontrak **unverified** dengan ABI hasil tebakan. Salah urutan field = fee salah rute dan permanen. Mitigasi wajib sebelum ke mainnet:
1. Minta ABI/SDK resmi ke tim Montra (paling ideal), **atau**
2. Ambil ABI dari bundle JS frontend resmi Montra (perlu izin host domain Montra), **dan**
3. Setiap launch Ownd melewati `eth_call` simulasi + uji di fork mainnet yang memverifikasi `feeRecipient` di event == alamat terverifikasi. Kalau tidak cocok, launch ditolak.

---

## 3. Resolver profil → alamat EVM

### pump.fun — keandalan: **TINGGI** (dengan syarat)
- Endpoint: `GET https://frontend-api-v3.pump.fun/users/{address}` [Terverifikasi]
  - Menerima alamat Solana **maupun** alamat EVM, dan mengembalikan profil yang sama (`userId` identik).
  - Field: `username`, `profile_image`, `followers`, `x_username`, `canonical_svm_wallet`, **`canonical_evm_wallet`**.
  - Contoh: `FsvpK8a…b7s` ↔ `0x8bf55750830c70050c450ea7b840e87fa83f5255`.
- `GET /users?limit=N` mengembalikan daftar profil (yang teratas tampaknya diurutkan berdasarkan followers, contohnya akun 341k followers), cocok sebagai sumber Explore.
- **Tidak semua profil punya `canonical_evm_wallet`.** Contoh yang tidak punya: user `DrfWmx…`. Profil seperti ini **tidak boleh di-tokenize** (aturan #1).
- Verifikasi silang yang disarankan: (a) round-trip `users/{evm}` harus mengembalikan `userId` yang sama, (b) alamat itu harus EOA (tanpa kode) di Elysium.
- [Belum] Saya belum bisa memastikan `canonical_evm_wallet` selalu wallet embedded Privy yang bisa di-export. Bisa jadi itu wallet eksternal yang di-link pengguna; itu tetap milik pengguna, tetapi panduan "export private key" bisa berbeda.
- **Risiko ToS:** `frontend-api-v3` adalah API internal dan tidak terdokumentasi. `robots.txt` pump.fun men-`Disallow: /api/` (domain utama; host API terpisah). API bisa berubah atau diberi rate limit kapan saja, dan scraping massal kemungkinan melanggar ToS. Mitigasi: cache agresif, rate limit rendah, User-Agent generik, tanpa bypass proteksi bot, dan siap pindah ke sumber resmi kalau ada.

### Fomo (fomo.family) — keandalan: **RENDAH–SEDANG**
- **Tidak ditemukan API publik resmi** dari Fomo.
- Ada beberapa API **pihak ketiga tidak resmi** (fomoapi.io, fomoscan.sh, getfomoapi.fun, pumpfomo.com) yang mengklaim memetakan handle → alamat Solana/EVM. Path dan format respons mereka saling berbeda, dan sebagian butuh API key. Data dari perantara seperti ini **tidak memenuhi standar aturan #1** kecuali diverifikasi silang.
- Sumber on-chain (Base/BSC): sebuah alamat bisa dibuktikan aktif lewat router Fomo, tetapi tidak bisa dibuktikan milik *handle* tertentu tanpa data Fomo.
- Saya belum mengakses domain Fomo sendiri karena hostnya tidak diizinkan di environment ini. **Langkah berikut:** izinkan domain resmi Fomo, lalu cek apakah aplikasi web Fomo mengekspos endpoint profil dengan alamat EVM (seperti pump.fun).
- Usulan: sebelum ada sumber resmi, profil Fomo **ditampilkan tetapi tidak bisa di-tokenize**, atau hanya bisa jika pemilik akun sendiri membuktikan kepemilikan (tanda tangan + bukti di bio Fomo). Vault klaim adalah Fase 2, jadi tidak saya kerjakan tanpa izin.

### Pernyataan "satu alamat EVM sama di semua chain"
Untuk pump.fun, terkonfirmasi ada satu `canonical_evm_wallet` per profil. Bahwa wallet itu bisa di-export dan dipakai di Elysium secara teori benar untuk wallet EOA (alamat EOA sama di semua chain EVM), tetapi **belum diuji end-to-end** (export → MetaMask → Elysium).

---

## 4. Deteksi "satu profil = satu token" (aturan #2)

Tiga lapis:
1. DB Ownd: unique constraint `(platform, profileId)`.
2. On-chain: indexer membaca **semua** event launch factory (bukan hanya dari Ownd) dan menolak kalau `feeRecipient` == alamat profil sudah pernah dipakai.
3. Heuristik metadata: nama/gambar yang cocok dengan profil (misalnya URL `images.pump.fun`). Ini hanya peringatan, bukan blokir otomatis.

Catatan: launch di atas `0x00e476…0000` tidak memakai alamat pemilik profil, jadi lapis 2 tidak menangkapnya. Itu bukan pelanggaran rute fee, tetapi perlu kebijakan apakah token pihak lain seperti itu dihitung "sudah di-tokenize".

---

## 5. ⚠ Montra tidak ada di testnet (konflik aturan #5)

Di Elysium testnet (`99801`, blok ~32,6 jt), alamat registry, factory, hook, dan PoolManager **semuanya tanpa kode**. Hanya Permit2 yang ada. Saya juga tidak menemukan alamat testnet Montra resmi di sumber mana pun.

Opsi (rekomendasi saya: **A + C**):
- **A. Fork mainnet lokal** (Foundry `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 31337`). Kita memakai kontrak Montra asli **tanpa menyentuh mainnet**, karena tidak ada transaksi yang dikirim ke jaringan nyata. Cara ini memungkinkan menguji parameter launch secara end-to-end dan memverifikasi `feeRecipient` di event. Butuh persetujuanmu karena membaca state mainnet via RPC (read-only).
- **B. Mock kontrak di testnet asli** yang meniru ABI. Berguna untuk alur UI dan wallet di jaringan publik, tetapi tidak membuktikan perilaku kontrak Montra yang sebenarnya.
- **C. Minta tim Montra** untuk deployment testnet + ABI resmi.

---

## 6. Rencana arsitektur (Fase 1, setelah disetujui)

```
apps/web      Next.js (App Router) + TS + Tailwind + wagmi/viem
  ├─ /explore            profil top (pump.fun dulu; Fomo read-only)
  ├─ /tokenize/[id]      resolver → pilih tier → preview → simulate → sign
  ├─ /token/[address]    harga, chart, trade (UniversalRouter v4), total fee, label "Unofficial"
  ├─ /claim              panduan export key Privy → MetaMask → tambah Elysium
  └─ /opt-out            form + verifikasi kepemilikan via signature (EIP-191/SIWE)
packages/core  (murni TS, dites dengan vitest)
  ├─ resolver/pumpfun.ts   fetch + validasi (zod) + round-trip + cek EOA → {address, sources[], level}
  ├─ resolver/fomo.ts      stub; level "unverified" sampai ada sumber resmi
  ├─ montra/registry.ts    baca alamat factory/hook/router dari registry
  ├─ montra/launch.ts      buildLaunchParams() + encode + guard (recipient wajib terverifikasi, bps=10000, tier diizinkan)
  └─ montra/events.ts      decode event launch via topic0
apps/indexer  Node worker: polling getLogs factory → Postgres (dev: SQLite via Drizzle)
  tabel: profiles, tokens, launches, opt_outs, fee_snapshots
```

Guard keras di `buildLaunchParams` (diuji unit):
- Tolak kalau `recipient` bukan hasil resolver dengan level `verified`.
- Tolak kalau profil sudah punya token (DB + on-chain).
- Tolak chain selain fork/testnet kecuali `ALLOW_MAINNET=true` (default false).
- Wajib `simulateContract` dan cek `feeRecipient` di log hasil simulasi == alamat terverifikasi sebelum tanda tangan.
- Nama/simbol token **tanpa** nama atau logo merek Fomo/pump.fun. Metadata deskripsi diawali "Unofficial — dibuat komunitas".

Konfigurasi: `.env` (RPC, DB URL, `ALLOW_MAINNET`), dengan `.env.example` di-commit. Tidak ada key di repo.

---

## 7. Yang saya butuhkan darimu

1. **Persetujuan rencana** di atas.
2. **Strategi testnet**: setuju opsi A (fork lokal read-only dari RPC mainnet) + B/C?
3. **Tier 5%**: boleh dihapus dari UI sampai preset 5% ber-quote HYPE ditemukan atau dikonfirmasi?
4. **Fomo**: setuju Fomo read-only (tidak bisa di-tokenize) di MVP? Dan bolehkah saya menambahkan domain resmi Fomo ke allowlist untuk investigasi lanjutan?
5. **Kontak Montra**: punya akses ke tim Montra untuk ABI resmi? Atau izinkan saya mengambil ABI dari bundle frontend Montra (sebutkan domain resminya).
6. **Kebijakan duplikat**: apakah token pihak ketiga yang meniru profil (seperti pola `0x00e476…0000`) dianggap "sudah di-tokenize"?

## Lampiran: environment
Saya membuat environment cloud personal **"Ownd"** dengan allowlist: `rpc.elysium.kinetiq.xyz`, `testnet-rpc.elysium.kinetiq.xyz`, `elysium.kinetiq.xyz`, `pump.fun`, `frontend-api-v3.pump.fun`. Situs sekunder (dokumen Sumo, Bitquery, Bitrue, Fernhollow) tidak bisa diakses dari sini, sehingga klaim dari situs-situs itu tidak dipakai sebagai dasar.
