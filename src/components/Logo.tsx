export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <defs>
        <linearGradient id="og" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ff8a3d" />
          <stop offset="1" stopColor="#ff4f8b" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="url(#og)" />
      <circle cx="16" cy="16" r="7.2" stroke="#0b0a10" strokeWidth="3.2" />
      <circle cx="22.6" cy="9.4" r="2.6" fill="#0b0a10" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="font-display text-[22px] font-extrabold tracking-tight">ownd</span>
    </span>
  );
}
