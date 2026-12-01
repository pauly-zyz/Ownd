/** Rule 3: never look official. Every token carries this label. */
export const UNOFFICIAL_LABEL = "Unofficial — dibuat komunitas";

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
  const base = `${UNOFFICIAL_LABEL}. Token komunitas untuk profil @${opts.username} (${platformLabel(opts.platform)}). Tidak berafiliasi dengan, didukung, atau dibuat oleh ${platformLabel(opts.platform)} maupun pemilik akun. Creator fee mengalir ke alamat EVM pemilik akun.`;
  return opts.extra ? `${base} ${opts.extra}` : base;
}
