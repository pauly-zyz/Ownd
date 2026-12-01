"use client";
import { useState } from "react";
import { UNOFFICIAL_LABEL } from "@/core/branding";

export function Unofficial() {
  return (
    <span className="unofficial">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
      {UNOFFICIAL_LABEL}
    </span>
  );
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

const GRADS = ["from-[#ff8a3d] to-[#ff4f8b]", "from-[#7c5cff] to-[#ff4f8b]", "from-[#22d3ee] to-[#6366f1]", "from-[#f59e0b] to-[#ef4444]", "from-[#10b981] to-[#06b6d4]"];

export function Avatar({ src, alt, size = 44, ring = false }: { src?: string | null; alt: string; size?: number; ring?: boolean }) {
  const [broken, setBroken] = useState(false);
  const g = GRADS[[...alt].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];
  const inner = src && !broken ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={size} height={size} className="h-full w-full rounded-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <div className={`flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br ${g} font-display font-bold text-white`} style={{ fontSize: size * 0.4 }}>
      {alt.replace(/^@/, "").slice(0, 1).toUpperCase()}
    </div>
  );
  return (
    <div className={`shrink-0 rounded-full ${ring ? "bg-gradient-to-br from-accent to-accent-hot p-[2px]" : "border border-white/10"}`} style={{ width: size, height: size }}>
      {inner}
    </div>
  );
}
