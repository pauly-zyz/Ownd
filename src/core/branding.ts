/** Every token description starts with this, followed by a short non-endorsement statement. */
export const COMMUNITY_LABEL = "Community token";
export const NOT_ENDORSED = "Not created or endorsed by the account owner";

/** Brand terms that must not appear in token name/symbol (case/spacing-insensitive). */
const BRAND_PATTERNS = [/pump\s*\.?\s*fun/i, /fomo/i, /\bpump\.?fun\b/i];

export function containsBrand(s: string): boolean {
  const compact = s.replace(/[\s_\-]/g, "");
  return BRAND_PATTERNS.some((re) => re.test(s) || re.test(compact));
}

export function platformLabel(p: "pumpfun" | "fomo"): string {
  // Plain text only; no logos, no brand styling.
  return p === "pumpfun" ? "pump.fun" : "Fomo";
}

export function buildDescription(opts: { username: string; platform: "pumpfun" | "fomo"; extra?: string }): string {
  const base = `${COMMUNITY_LABEL} for the @${opts.username} profile (${platformLabel(opts.platform)}). ${NOT_ENDORSED} or ${platformLabel(opts.platform)}. Creator fees flow to the account owner's EVM address.`;
  return opts.extra ? `${base} ${opts.extra}` : base;
}
