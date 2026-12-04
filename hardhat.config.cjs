// Local fork of Robinhood Chain mainnet for testing. Never sends txs to the real network.
// Uses chainId 31337 so wallets/app never confuse it with mainnet (4663).
// The public RPC keeps only ~1,000 recent blocks of state, so fork at (or near) the head and
// run the test right away.
const forkUrl = process.env.FORK_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
module.exports = {
  networks: {
    hardhat: {
      chainId: 31337,
      forking: { url: forkUrl, ...(process.env.FORK_BLOCK ? { blockNumber: Number(process.env.FORK_BLOCK) } : {}) },
      chains: { 4663: { hardforkHistory: { cancun: 0 } } },
      hardfork: "cancun",
      mining: { auto: true },
    },
  },
};
