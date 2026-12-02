/** Ownd mark (brand concept D): mint/lavender capsule inside an orbit ring, on deep space. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const id = `om${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b9ffdc" /><stop offset=".5" stopColor="#5fe8a6" /><stop offset="1" stopColor="#1fb979" /></linearGradient>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f1efff" /><stop offset=".5" stopColor="#bdb6ff" /><stop offset="1" stopColor="#7f76e8" /></linearGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="0"><stop stopColor="#7cf2b6" /><stop offset=".55" stopColor="#b0e6e4" /><stop offset="1" stopColor="#b3adff" /></linearGradient>
        <radialGradient id={`${id}bg`} cx=".3" cy=".25" r="1"><stop stopColor="#15304a" /><stop offset=".55" stopColor="#0d0a2a" /><stop offset="1" stopColor="#1a1450" /></radialGradient>
        <clipPath id={`${id}f`}><rect x="-20" y="32" width="104" height="60" transform="rotate(-16 32 32)" /></clipPath>
        <clipPath id={`${id}b`}><rect x="-20" y="-28" width="104" height="60" transform="rotate(-16 32 32)" /></clipPath>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="17" fill={`url(#${id}bg)`} />
      <rect x="1.5" y="1.5" width="61" height="61" rx="16.5" stroke="rgba(203,208,235,.22)" />
      <ellipse cx="32" cy="32" rx="26" ry="8" transform="rotate(-16 32 32)" stroke={`url(#${id}r)`} strokeOpacity=".35" strokeWidth="2" clipPath={`url(#${id}b)`} />
      <g transform="rotate(-36 32 32)">
        <path d="M24 25h8v14h-8a7 7 0 0 1 0-14z" fill={`url(#${id}m)`} />
        <path d="M32 25h8a7 7 0 0 1 0 14h-8z" fill={`url(#${id}l)`} />
        <rect x="21.5" y="27" width="9" height="2.4" rx="1.2" fill="#fff" fillOpacity=".55" />
      </g>
      <ellipse cx="32" cy="32" rx="26" ry="8" transform="rotate(-16 32 32)" stroke={`url(#${id}r)`} strokeWidth="2" clipPath={`url(#${id}f)`} />
      <circle cx="54.3" cy="25.6" r="2.4" fill="#e4e1ff" />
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
