import { getAddress, isAddress, type Address } from "viem";
import { z } from "zod";
import type { Fetcher } from "./types";

/**
 * Client for fomoapi.io — an independent (unofficial) index of Fomo profiles and their wallets.
 * Used for DISPLAY (Explore leaderboard) and as an independent cross-check when a Fomo owner
 * registers. It is never, on its own, enough to route fees (rule 1): tokenization still needs the
 * owner's signature from that wallet.
 * Credits: the leaderboard is cheap; a per-handle lookup is expensive — callers must cache.
 */

const walletsSchema = z
  .object({
    solana: z.string().nullable().optional(),
    evm: z.string().nullable().optional(),
    verified: z.boolean().optional(),
    evidence: z.record(z.string()).optional(),
  })
  .partial();

const traderSchema = z.object({
  handle: z.string().min(1),
  userId: z.string().optional(),
  displayName: z.string().nullable().optional(),
  avatar: z.string().nullable().optional(),
  profilePictureLink: z.string().nullable().optional(),
  followers: z.number().nullable().optional(),
  pnlUsd: z.number().nullable().optional(),
  volumeUsd: z.number().nullable().optional(),
  rank: z.number().nullable().optional(),
  wallets: walletsSchema.nullable().optional(),
});

export interface FomoIndexProfile {
  handle: string; // lowercase
  userId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  followers: number | null;
  pnlUsd: number | null;
  rank: number | null;
  evm: Address | null;
  solana: string | null;
  walletVerified: boolean;
  evidence: string | null;
}

export type FomoWindow = "24h" | "7d" | "30d" | "all";

function toProfile(t: z.infer<typeof traderSchema>): FomoIndexProfile {
  const evm = t.wallets?.evm && isAddress(t.wallets.evm, { strict: false }) ? getAddress(t.wallets.evm) : null;
  return {
    handle: t.handle.toLowerCase(),
    userId: t.userId ?? null,
    displayName: t.displayName ?? null,
    avatarUrl: t.avatar ?? t.profilePictureLink ?? null,
    followers: t.followers ?? null,
    pnlUsd: t.pnlUsd ?? null,
    rank: t.rank ?? null,
    evm,
    solana: t.wallets?.solana ?? null,
    walletVerified: !!t.wallets?.verified,
    evidence: t.wallets?.evidence?.evm ?? null,
  };
}

export class FomoApiClient {
  private base: string;
  private fetcher: Fetcher;
  constructor(private opts: { apiKey: string; base?: string; fetcher?: Fetcher; userAgent?: string }) {
    this.base = (opts.base ?? "https://api.fomoapi.io").replace(/\/$/, "");
    this.fetcher = opts.fetcher ?? fetch;
  }

  private async get(path: string): Promise<{ status: number; body: unknown }> {
    const res = await this.fetcher(`${this.base}${path}`, {
      headers: { accept: "application/json", authorization: `Bearer ${this.opts.apiKey}`, "user-agent": this.opts.userAgent ?? "ownd/0.1" },
      cache: "no-store",
    } as RequestInit);
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }

  async leaderboard(window: FomoWindow = "7d", limit = 50): Promise<FomoIndexProfile[]> {
    const { status, body } = await this.get(`/v2/leaderboard/${window}?limit=${Math.min(Math.max(limit, 1), 100)}`);
    if (status !== 200) throw new Error(`fomoapi leaderboard returned ${status}`);
    const parsed = z.object({ traders: z.array(z.unknown()) }).safeParse(body);
    if (!parsed.success) throw new Error("fomoapi: unexpected leaderboard shape");
    const out: FomoIndexProfile[] = [];
    const seen = new Set<string>();
    for (const raw of parsed.data.traders) {
      const t = traderSchema.safeParse(raw);
      if (!t.success) continue;
      const p = toProfile(t.data);
      if (seen.has(p.handle)) continue;
      seen.add(p.handle);
      out.push(p);
    }
    return out;
  }

  /** Expensive lookup. Returns null when the handle is unknown. */
  async user(handle: string): Promise<FomoIndexProfile | null> {
    const { status, body } = await this.get(`/v2/users/${encodeURIComponent(handle)}`);
    if (status === 404 || status === 503) return null; // 503 observed for unknown handles (credits refunded)
    if (status !== 200) throw new Error(`fomoapi user returned ${status}`);
    const t = traderSchema.safeParse(body);
    return t.success ? toProfile(t.data) : null;
  }
}
