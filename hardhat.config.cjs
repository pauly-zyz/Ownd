// Local fork of Elysium mainnet for read-only testing. Never sends txs to the real network.
// Uses chainId 31337 so wallets/app never confuse it with mainnet (99901).
const forkUrl = process.env.FORK_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
module.exports = {
  networks: {
    hardhat: {
      chainId: 31337,
      forking: { url: forkUrl, ...(process.env.FORK_BLOCK ? { blockNumber: Number(process.env.FORK_BLOCK) } : {}) },
      chains: { 99901: { hardforkHistory: { cancun: 0 } } },
      hardfork: "cancun",
      mining: { auto: true },
    },
  },
};
