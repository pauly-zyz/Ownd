import { getAddress, isAddress, zeroAddress, type Address } from "viem";
import { z } from "zod";
import type { ChainProbe, Fetcher, ProfileSummary, ResolvedProfile, VerificationSource } from "./types";

/**
 * pump.fun resolver.
 *
 * Source: pump.fun's (undocumented) frontend API. `GET /users/{address}` accepts either the
 * Solana or the EVM address and returns `canonical_evm_wallet`. We require ALL of:
 *   1. profile has `canonical_evm_wallet` that is a valid, non-zero EVM address
 *   2. round-trip `GET /users/{evm}` returns the same `userId`
 *   3. the address has no bytecode on Elysium (EOA, like a Privy embedded wallet)
 * Anything else => "unverified" => tokenization is refused (rule 1).
 */

const userSchema = z.object({
  address: z.string(),
  userId: z.string().min(1),
  username: z.string().nullable().optional(),
  profile_image: z.string().nullable().optional(),
  followers: z.number().nullable().optional(),
  x_username: z.string().nullable().optional(),
  is_banned: z.boolean().optional(),
  canonical_svm_wallet: z.string().nullable().optional(),
  canonical_evm_wallet: z.string().nullable().optional(),
});
export type PumpUser = z.infer<typeof userSchema>;

export interface PumpfunResolverOptions {
  apiBase?: string;
  fetcher?: Fetcher;
  userAgent?: string;
  chain?: ChainProbe;
  now?: () => Date;
}

export class PumpfunResolver {
  private apiBase: string;
  private fetcher: Fetcher;
  private ua: string;
  private chain?: ChainProbe;
  private now: () => Date;

  constructor(opts: PumpfunResolverOptions = {}) {
    this.apiBase = (opts.apiBase ?? "https://frontend-api-v3.pump.fun").replace(/\/$/, "");
    this.fetcher = opts.fetcher ?? fetch;
    this.ua = opts.userAgent ?? "ownd-resolver/0.1";
    this.chain = opts.chain;
    this.now = opts.now ?? (() => new Date());
  }

  private async getJson(path: string): Promise<{ status: number; body: unknown }> {
    const res = await this.fetcher(`${this.apiBase}${path}`, {
      headers: { accept: "application/json", "user-agent": this.ua },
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

  async fetchUser(addressOrId: string): Promise<PumpUser | null> {
    if (!/^[A-Za-z0-9]{20,64}$/.test(addressOrId) && !isAddress(addressOrId)) {
      throw new Error("Invalid pump.fun address");
    }
    const { status, body } = await this.getJson(`/users/${encodeURIComponent(addressOrId)}`);
    if (status === 404) return null;
    if (status !== 200) throw new Error(`pump.fun API returned ${status}`);
    const parsed = userSchema.safeParse(body);
    if (!parsed.success) throw new Error("pump.fun API: unexpected response shape");
    return parsed.data;
  }

  /** Top profiles (sorted by followers by the API). */
  async listTop(limit = 50, offset = 0): Promise<ProfileSummary[]> {
    const { status, body } = await this.getJson(`/users?limit=${Math.min(limit, 100)}&offset=${Math.max(offset, 0)}`);
    if (status !== 200 || !Array.isArray(body)) throw new Error(`pump.fun API returned ${status}`);
    const out: ProfileSummary[] = [];
    const seen = new Set<string>();
    for (const raw of body) {
      const p = userSchema.safeParse(raw);
      if (!p.success || p.data.is_banned || seen.has(p.data.userId)) continue;
      seen.add(p.data.userId);
      out.push(toSummary(p.data));
    }
    return out;
  }

  async resolve(addressOrId: string): Promise<ResolvedProfile | null> {
    const t = () => this.now().toISOString();
    const user = await this.fetchUser(addressOrId);
    if (!user) return null;
    const summary = toSummary(user);
    const sources: VerificationSource[] = [];
    const reasons: string[] = [];

    const raw = user.canonical_evm_wallet ?? null;
    const valid = !!raw && isAddress(raw, { strict: false }) && raw.toLowerCase() !== zeroAddress;
    sources.push({
      kind: "pumpfun_api",
      label: "pump.fun API: canonical_evm_wallet",
      ok: valid,
      url: `${this.apiBase}/users/${user.address}`,
      detail: raw ?? "none",
      checkedAt: t(),
    });
    if (user.is_banned) reasons.push("Profile is banned on pump.fun.");
    if (!valid) {
      reasons.push("Profile has no valid EVM address (canonical_evm_wallet).");
      return { ...summary, level: "unverified", evmAddress: null, sources, reasons };
    }
    const evm = getAddress(raw!);

    // Round-trip: the EVM address must resolve back to the same pump.fun account.
    let rtOk = false;
    let rtDetail = "";
    try {
      const back = await this.fetchUser(evm);
      rtOk = !!back && back.userId === user.userId && (back.canonical_evm_wallet ?? "").toLowerCase() === evm.toLowerCase();
      rtDetail = back ? `userId ${back.userId}` : "not found";
    } catch (e) {
      rtDetail = (e as Error).message;
    }
    sources.push({ kind: "pumpfun_roundtrip", label: "Round-trip: EVM address → same profile", ok: rtOk, url: `${this.apiBase}/users/${evm}`, detail: rtDetail, checkedAt: t() });
    if (!rtOk) reasons.push("Round-trip of the EVM address does not return the same profile.");

    // EOA check on Elysium.
    if (this.chain) {
      let eoa = false;
      let detail = "";
      try {
        const code = await this.chain.getCode(evm);
        eoa = !code || code === "0x";
        if (eoa) detail = "EOA (no bytecode)";
        else if (/^0xef0100[0-9a-fA-F]{40}$/.test(code!)) detail = `EOA with an EIP-7702 delegation to 0x${code!.slice(8)} — may reject HYPE transfers`;
        else detail = `contract (${(code!.length - 2) / 2} bytes)`;
      } catch (e) {
        detail = `check failed (${String((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0].slice(0, 80)})`;
      }
      sources.push({ kind: "chain_eoa", label: "Address is a plain EOA on Elysium", ok: eoa, detail, checkedAt: t() });
      if (!eoa) reasons.push(`Address is not a plain EOA on Elysium: ${detail}.`);
    } else {
      reasons.push("On-chain (EOA) check was not run.");
      sources.push({ kind: "chain_eoa", label: "Address is a plain EOA on Elysium", ok: false, detail: "not checked", checkedAt: t() });
    }

    const verified = reasons.length === 0;
    return { ...summary, reportedEvmAddress: evm, level: verified ? "verified" : "unverified", evmAddress: verified ? evm : null, sources, reasons };
  }
}

function toSummary(u: PumpUser): ProfileSummary {
  const evm = u.canonical_evm_wallet && isAddress(u.canonical_evm_wallet, { strict: false }) ? getAddress(u.canonical_evm_wallet) : null;
  const primary = u.canonical_svm_wallet ?? u.address;
  return {
    platform: "pumpfun",
    profileId: u.userId,
    username: u.username ?? primary.slice(0, 8),
    avatarUrl: u.profile_image ?? null,
    followers: u.followers ?? null,
    xUsername: u.x_username ?? null,
    primaryWallet: primary,
    reportedEvmAddress: evm as Address | null,
    profileUrl: `https://pump.fun/profile/${primary}`,
  };
}
