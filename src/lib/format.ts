import { formatEther } from "viem";
export const short = (a?: string | null, n = 4) => (a ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : "—");
export const hype = (wei: string | bigint, dp = 4) => {
  const v = Number(formatEther(typeof wei === "string" ? BigInt(wei) : wei));
  return v === 0 ? "0" : v < 10 ** -dp ? `<${10 ** -dp}` : v.toLocaleString("en-US", { maximumFractionDigits: dp });
};
export const compact = (n: number | null | undefined) => (n == null ? "—" : Intl.NumberFormat("en-US", { notation: "compact" }).format(n));
export const price = (p: number | null | undefined) => (p == null || p === 0 ? "—" : p < 1e-6 ? p.toExponential(3) : p.toPrecision(4));
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code, status: r.status });
  return j as T;
}
