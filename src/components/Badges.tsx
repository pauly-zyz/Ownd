"use client";
import { useState } from "react";

/** Neutral community-token chip (replaces the old warning badge). */
export function CommunityChip() {
  return <span className="inline-flex items-center gap-1.5 rounded-full border border-paper-line bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-ink-soft">Community token</span>;
}

/** One quiet line making clear the account owner did not create or endorse the token. */
export function NotEndorsed({ username }: { username: string }) {
  return <p className="text-xs text-ink-mute">Not created or endorsed by @{username}.</p>;
}

export function Pill({ tone = "mute", children }: { tone?: "good" | "warn" | "bad" | "mute" | "accent"; children: React.ReactNode }) {
  const map = {
    good: "border-good/25 bg-good-soft text-good",
    warn: "border-warn/25 bg-warn-soft text-warn",
    bad: "border-bad/25 bg-bad-soft text-bad",
    mute: "border-paper-line bg-white/[0.03] text-ink-mute",
    accent: "border-accent/30 bg-accent-soft text-accent",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${map[tone]}`}>{children}</span>;
}

const GRADS = ["from-[#7cf2b6] to-[#b3adff]", "from-[#8b83ff] to-[#c9c5ff]", "from-[#34e89e] to-[#22d3ee]", "from-[#a5b4fc] to-[#f0abfc]", "from-[#5eead4] to-[#818cf8]"];

export function Avatar({ src, alt, size = 44, ring = false }: { src?: string | null; alt: string; size?: number; ring?: boolean }) {
  const [broken, setBroken] = useState(false);
  const g = GRADS[[...alt].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];
  const inner = src && !broken ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={size} height={size} className="h-full w-full rounded-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <div className={`flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br ${g} font-display font-bold text-[#0b0a24]`} style={{ fontSize: size * 0.4 }}>
      {alt.replace(/^@/, "").slice(0, 1).toUpperCase()}
    </div>
  );
  return (
    <div className={`shrink-0 rounded-full ${ring ? "bg-gradient-to-br from-accent to-accent-hot p-[2px]" : "border border-white/10"}`} style={{ width: size, height: size }}>
      {inner}
    </div>
  );
}
