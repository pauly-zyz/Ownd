"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const LINKS = [
  { href: "/", label: "Explore" },
  { href: "/tokens", label: "Tokens" },
  { href: "/claim", label: "Claim fees" },
  { href: "/fomo/register", label: "Register Fomo" },
  { href: "/opt-out", label: "Opt out" },
];

export function Nav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  return (
    <>
      <nav className="hidden items-center gap-1 rounded-full border border-paper-line bg-black/30 p-1 text-sm md:flex">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`rounded-full px-3.5 py-1.5 transition ${active(l.href) ? "bg-white/10 text-ink" : "text-ink-mute hover:text-ink"}`}>
            {l.label}
          </Link>
        ))}
      </nav>
      <button className="btn-ghost px-3 md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} /></svg>
      </button>
      {open && (
        <div className="absolute inset-x-4 top-full z-50 mt-2 grid gap-1 rounded-2xl border border-paper-line bg-paper-card p-2 shadow-card md:hidden">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className={`rounded-xl px-3 py-2.5 text-sm ${active(l.href) ? "bg-white/10" : "text-ink-soft"}`}>{l.label}</Link>
          ))}
        </div>
      )}
    </>
  );
}
