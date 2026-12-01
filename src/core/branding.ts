/** Rule 3: never look official. Every token carries this label. */
export const UNOFFICIAL_LABEL = "Unofficial — community-made";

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
  const base = `${UNOFFICIAL_LABEL}. Community token for the @${opts.username} profile (${platformLabel(opts.platform)}). Not affiliated with, endorsed or created by ${platformLabel(opts.platform)} or the account owner. Creator fees flow to the account owner's EVM address.`;
  return opts.extra ? `${base} ${opts.extra}` : base;
}
