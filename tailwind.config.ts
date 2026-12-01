import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#16161d", soft: "#3b3b48", mute: "#6b6b7b" },
        paper: { DEFAULT: "#fafaf7", card: "#ffffff", line: "#e6e4dc" },
        accent: { DEFAULT: "#4f46e5", soft: "#eef0ff" },
        warn: { DEFAULT: "#b45309", soft: "#fff7e6" },
        bad: { DEFAULT: "#b91c1c", soft: "#fdecec" },
        good: { DEFAULT: "#047857", soft: "#e7f6ef" },
      },
      fontFamily: { sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"] },
    },
  },
  plugins: [],
} satisfies Config;
