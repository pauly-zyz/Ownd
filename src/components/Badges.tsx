import { UNOFFICIAL_LABEL } from "@/core/branding";

export function Unofficial() {
  return <span className="unofficial">{UNOFFICIAL_LABEL}</span>;
}

export function Pill({ tone = "mute", children }: { tone?: "good" | "warn" | "bad" | "mute" | "accent"; children: React.ReactNode }) {
  const map = {
    good: "bg-good-soft text-good",
    warn: "bg-warn-soft text-warn",
    bad: "bg-bad-soft text-bad",
    mute: "bg-paper text-ink-mute border border-paper-line",
    accent: "bg-accent-soft text-accent",
  } as const;
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${map[tone]}`}>{children}</span>;
}

export function Avatar({ src, alt, size = 40 }: { src?: string | null; alt: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={size} height={size} className="shrink-0 rounded-full border border-paper-line object-cover" style={{ width: size, height: size }} loading="lazy" referrerPolicy="no-referrer" />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-paper-line text-sm font-semibold text-ink-mute" style={{ width: size, height: size }}>
      {alt.slice(0, 1).toUpperCase()}
    </div>
  );
}
