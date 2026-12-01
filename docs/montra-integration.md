# Integrasi Montra — hasil reverse-engineering & verifikasi

Kontrak inti Montra **tidak terverifikasi** di explorer Elysium. Semua yang ada di sini diturunkan dari transaksi mainnet nyata dan dibuktikan di **fork lokal mainnet** (Hardhat, chainId 31337). Tidak ada transaksi yang dikirim ke jaringan nyata.

## Alamat (dibaca dari registry `0xF1E2…2aa7`)
| Peran | Alamat |
|---|---|
| Factory (proxy ERC-1967) | `0x38d3ef3a06d18fa3286fb5deafe611be725fcd15` → impl `0x54b5b72311fa360cd827ccaf2835bfba44f63840` |
| Hook | `0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec` |
| PoolManager (v4) | `0xe2e105d3f7209a9da11f83ccf3e7398a753823f1` |
| UniversalRouter | `0xa13f7611115752deb2b13813bdde16a5073e4b45` |
| Permit2 | `0x000000000022d473030f116ddee9f6b43ac78ba3` |
| Quoter (v4) | `0x379f556c5a748bd7cc9baf0f7a344094ac1814f5` |

Ownd membaca registry saat startup (`src/core/montra/registry.ts`). Konstanta di atas hanya cadangan.

## Launch — `factory.0x579ba2d5(LaunchParams)`
Nama fungsi tidak diketahui, tetapi encoding ABI-nya terbukti: decode lalu encode ulang calldata mainnet asli menghasilkan **byte yang identik** (`tests/launch-params.test.ts`).

```
(string name, string symbol, bytes metadataURI,
 (string image, string description, string[5] socials) meta,
 uint256 configId, uint256 totalSupply /*1e27*/, bytes32 salt,
 address[] recipients, uint256[] bps /*sum 10000*/,
 uint256 initialBuyHype /*== msg.value*/, uint256 minTokensOut,
 uint256, uint256, uint256, uint256 /*selalu 0*/)
```
- `recipients` kosong → fee ke `msg.sender`. Ownd **selalu** mengisi tepat satu penerima (alamat terverifikasi) dengan `bps = [10000]`.
- Tidak ada biaya launch terpisah: `msg.value == initialBuyHype`.
- Di fork, launch dengan `recipients=[R]`, `R ≠ msg.sender` → `feeRecipient` di event == R ✔.

### configId → tier (dikonfirmasi di fork, quote HYPE, tanpa anti-snipe)
| configId | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| Fee total | 1% | 2% | 3% | 5% | 10% |

Montra mengambil 0,4% di semua tier. Pola: `configId = tier + 5 × levelAntiSnipe`; nilai ≥ 512 memakai MONTRA sebagai quote. Ownd hanya memakai 0–4.

### Event launch (factory)
`topic0 = 0x4961817c…4c6f`, topics `[sig, token, creator, poolId]`, data `[configId, quoteToken, ?, totalSupply, tick, feeRecipient, ?, initialBuyHype, tokensOut]`.

## Pool
`PoolKey = (HYPE=address(0), token, fee=0x800000 (dynamic), tickSpacing=200, hooks=hook)`. `poolIdOf(key)` cocok dengan `poolId` on-chain (diuji). Harga dibaca dari `PoolManager.extsload(keccak(poolId, 6))` (slot0).

## Trade
UniversalRouter `execute(0x10 V4_SWAP, [actions 0x060c0f: SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL])`. Beli (HYPE→token) dan jual (token→HYPE via Permit2) **berhasil di fork**. Quoter v4 `quoteExactInputSingle` dipakai untuk minimum output.

## Creator fee & klaim
- Fee menumpuk di hook (dalam HYPE). Penerima menarik sendiri: `hook.0x96c144f0(bytes32 poolId, address to)` → `uint256`.
- Pemanggil selain penerima → revert `0x586d3357` (diverifikasi di mainnet via `eth_call`; launcher **tidak bisa** mengklaim).
- `eth_call` dari penerima mengembalikan jumlah yang bisa diklaim. Ownd memakai ini untuk "Siap diklaim". Diuji pada 120 pool mainnet: 39 pool > 0, 81 pool = 0, tanpa revert.
- Event klaim: hook `0x8e516b1b…3ec7`, topics `[sig, poolId, recipient]`, data `[amount]`. Ownd menjumlahkannya sebagai "Sudah diklaim".
- **Terbukti end-to-end di fork** (`npm run test:fork`): setelah launch + beli + jual pada pool baru, penerima mengeksekusi `claim` dan menerima **tepat** jumlah hasil simulasi; setelahnya saldo yang bisa diklaim menjadi 0; indexer mencatat event klaim.
- `0xf4b3b1bc` = **transfer HYPE ke `to` gagal**. Ini terlihat di eksperimen awal karena penerimanya (akun dev Hardhat #1) punya delegasi EIP-7702 (`0xef0100…`) di Elysium mainnet yang menolak HYPE. Karena itu resolver Ownd menganggap alamat berdelegasi 7702 **tidak terverifikasi**. Penerima masih bisa mengklaim ke alamat lain lewat parameter `to`.

## Belum terbukti
- Imutabilitas rute fee setelah launch (tanpa source code). Tidak ditemukan fungsi atau event perubahan penerima, tetapi itu bukan bukti.
- Peran keeper (`feeMarket.0x5972af97`, `routeFiller.0xf638af77`, `hook.0x1d769828`). Tidak dibutuhkan untuk alur Ownd.
