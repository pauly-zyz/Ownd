import type { Config } from "tailwindcss";

/**
 * Ownd visual identity: deep ink background, glass surfaces, amber -> magenta accent.
 * Deliberately distinct from pump.fun (green) and Fomo (purple/space) — rule 3.
 */
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#f5f4f7", soft: "#bdbbc8", mute: "#7e7c8f" },
        paper: { DEFAULT: "#08080b", card: "#111018", line: "#24222f", raised: "#17151f" },
        accent: { DEFAULT: "#ff8a3d", hot: "#ff4f8b", soft: "#ff8a3d1f" },
        warn: { DEFAULT: "#fbbf24", soft: "#fbbf2414" },
        bad: { DEFAULT: "#fb7185", soft: "#fb718514" },
        good: { DEFAULT: "#4ade9a", soft: "#4ade9a14" },
      },
      fontFamily: {
        sans: ["'Inter Variable'", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["'Bricolage Grotesque Variable'", "'Inter Variable'", "ui-sans-serif", "sans-serif"],
        mono: ["'JetBrains Mono Variable'", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(255,138,61,.25), 0 10px 40px -10px rgba(255,79,139,.45)",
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
