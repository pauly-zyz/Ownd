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

/** Split a tiny price into parts for "0.0₇4883"-style rendering (zeros count shown as subscript). */
export function tinyPrice(p: number | null | undefined): { text: string } | { lead: string; zeros: number; digits: string } | null {
  if (p == null || !Number.isFinite(p) || p <= 0) return null;
  if (p >= 0.001) return { text: p >= 1 ? p.toLocaleString("en-US", { maximumFractionDigits: 4 }) : p.toPrecision(4) };
  const exp = Math.floor(Math.log10(p)); // e.g. -8 for 4.88e-8
  const zeros = -exp - 1;
  const digits = (p / 10 ** exp).toFixed(3).replace(".", "").replace(/0+$/, "") || "0";
  return { lead: "0.0", zeros, digits };
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
