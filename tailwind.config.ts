import type { Config } from "tailwindcss";

/**
 * Ownd visual identity: deep-space navy, glass surfaces, mint -> lavender accent (brand concept D).
 */
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#f3f2fc", soft: "#b9b7d6", mute: "#7d7a9e" },
        paper: { DEFAULT: "#06051a", card: "#0e0c26", line: "#242145", raised: "#151235" },
        accent: { DEFAULT: "#7cf2b6", hot: "#b3adff", soft: "#7cf2b61a" },
        warn: { DEFAULT: "#fbbf24", soft: "#fbbf2414" },
        bad: { DEFAULT: "#fb7185", soft: "#fb718514" },
        good: { DEFAULT: "#34d399", soft: "#34d39914" },
      },
      fontFamily: {
        sans: ["'Inter Variable'", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["'Bricolage Grotesque Variable'", "'Inter Variable'", "ui-sans-serif", "sans-serif"],
        mono: ["'JetBrains Mono Variable'", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(124,242,182,.22), 0 10px 40px -10px rgba(179,173,255,.45)",
        card: "0 1px 0 0 rgba(255,255,255,.04) inset, 0 20px 40px -24px rgba(0,0,0,.8)",
      },
      keyframes: {
        shimmer: { "100%": { transform: "translateX(100%)" } },
        floaty: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-10px)" } },
        fadeup: { from: { opacity: "0", transform: "translateY(12px)" }, to: { opacity: "1", transform: "none" } },
        marquee: { from: { transform: "translateX(0)" }, to: { transform: "translateX(-50%)" } },
      },
      animation: {
        floaty: "floaty 6s ease-in-out infinite",
        fadeup: "fadeup .6s cubic-bezier(.2,.7,.2,1) both",
        marquee: "marquee 40s linear infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
