# Integrasi Pons v2 (Robinhood Chain)

Sumber: dokumentasi resmi docs.ponsfamily.com. Setiap fungsi yang dipakai dicek lewat selector di bytecode dan `eth_call` langsung ke mainnet (kontrak bukan proxy; owner = Safe 2-of-3 `0x263e…19Dd`).

## Jaringan
| | |
|---|---|
| Chain | Robinhood Chain mainnet, chainId **4663**, gas ETH, blok ~0,1 dtk |
| RPC | `https://rpc.mainnet.chain.robinhood.com` (publik, rate-limited, `eth_getLogs` ≤10.000 log) |
| Explorer | robinhoodchain.blockscout.com |
| Testnet | 46630 — **Pons tidak ada di testnet** |

## Alamat kontrak (`src/core/pons/constants.ts`)
| Kontrak | Alamat |
|---|---|
| Factory (aktif) | `0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e` |
| Factory v2 arsip (hanya diindeks) | `0x7E1EAbd52Ae29598e6483F72dCf1a70b14284dB8` |
| Hook (Uniswap v4) | `0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044` |
| Escrow fee | `0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e` |
| LaunchAndBuy router | `0xe33E9E479dF8802cb0866d5d05258bEc4cF62948` |
| Sweep operator (relay publik) | `0xa1018c1D9655292A2dE0F7dEa9a0F848EaA8cA83` |
| PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` |
| UniversalRouter | `0x8876789976dEcBfCbBbe364623C63652db8C0904` |
| Quoter / StateView | `0xe202BB8d…82Ef` / `0xF3334192…673b` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

## Launch
- Tanpa buy awal: `factory.launchToken(params, 0, ETH)` dengan `value = launchFee()` (saat ini 0,0005 ETH).
- Dengan buy awal: `launchAndBuy(params, 0, ETH, quoteIn, minTokensOut, launcher, [])` dengan `value = launchFee + quoteIn` — launch dan buy atomik, tanpa celah sniping, tanpa exemption snipe-tax.
- `params.creatorFeeRecipient` = alamat EVM terverifikasi pemilik profil. `buybackEnabled = false` (fee dibayar ETH penuh). `creatorTaxBps` = tier pilihan (0, 1, 2, 3, 5, 10%).
- `expectedEconomics = previewLaunchEconomics(0, ETH)` dibaca tepat sebelum launch, sehingga transaksi revert kalau Pons mengubah syarat launch.
- Config 0: supply 1 miliar, fee curve 1%, graduasi di 4,2 ETH riil, lalu pool Uniswap v4 (fee 0, tickSpacing 200, hook Pons). `createGraduatedPool` boleh dipanggil siapa saja.

## Fee
1. Curve: `quoteFeeBalance` (70% bagian pemilik) + `creatorTaxBalance` (100% pemilik). Pool: `hook.pendingFees/pendingCreatorTax(poolId, ETH)`.
2. Sweep: `sweepOperator.sweepCurve(curve)` (siapa saja, cooldown 30 menit) / `sweepPool(poolId)` (1 jam), atau `curve.sweepFees(0)` oleh penerima fee sendiri.
3. Escrow mengkredit pemilik; `escrow.claim()` membayar **msg.sender** saja.

## Event yang diindeks
`TokenLaunched`, `CreatorFeeRecipientUpdated` (factory) · `CurveBuy`, `CurveSell`, `FeesSwept` (curve) · `Swap` (PoolManager, difilter poolId) · `PoolFeesSwept` (hook). Penerima fee setiap launch dibaca lewat `getLaunchedToken` (multicall).

## Verifikasi
- `tests/launch-params.test.ts`: decode + encode ulang byte-identik transaksi launch mainnet asli (`tests/fixtures/pons-mainnet-launch-0x624ebe45.json`), guard, matematika curve.
- `npm run test:fork`: 55 cek end-to-end di fork mainnet, termasuk klaim escrow dan trade setelah graduasi.
