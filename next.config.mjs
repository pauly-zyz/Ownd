/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Vercel has no local fork: default to Robinhood Chain testnet there. Mainnet is never a default.
  env: { NEXT_PUBLIC_DEFAULT_NETWORK: process.env.VERCEL ? "testnet" : "fork" },
  serverExternalPackages: ["@libsql/client", "libsql"],
  webpack: (config) => {
    // wagmi optional peer deps we don't use
    config.externals.push("pino-pretty", "lokijs", "encoding");
    return config;
  },
};
export default nextConfig;
