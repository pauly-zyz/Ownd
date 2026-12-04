"use client";
import { useEffect, useRef } from "react";

const SUB = "₀₁₂₃₄₅₆₇₈₉";
/** 0.0000000488 -> "0.0₇488" (DEX-style subscript zero count). */
function fmtTiny(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "0";
  if (p >= 0.001) return p.toPrecision(4);
  const exp = Math.floor(Math.log10(p));
  const zeros = String(-exp - 1).split("").map((d) => SUB[+d]).join("");
  const digits = (p / 10 ** exp).toFixed(2).replace(".", "").replace(/0+$/, "");
  return `0.0${zeros}${digits}`;
}

export function PriceChart({ points }: { points: { t: number; price: number }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current || points.length < 2) return;
    let disposed = false;
    let cleanup = () => {};
    import("lightweight-charts").then(({ createChart, ColorType }) => {
      if (disposed || !ref.current) return;
      const chart = createChart(ref.current, {
        height: 260,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#7e7c8f", fontFamily: "'Inter Variable', system-ui" },
        grid: { vertLines: { color: "rgba(255,255,255,0.04)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
        rightPriceScale: { borderColor: "rgba(255,255,255,0.08)" },
        timeScale: { borderColor: "rgba(255,255,255,0.08)", timeVisible: true },
        crosshair: { vertLine: { color: "rgba(179,173,255,0.45)" }, horzLine: { color: "rgba(179,173,255,0.45)" } },
        autoSize: true,
        localization: { priceFormatter: fmtTiny },
      });
      const s = chart.addAreaSeries({ lineColor: "#7cf2b6", topColor: "rgba(179,173,255,0.32)", bottomColor: "rgba(179,173,255,0)", lineWidth: 2, priceFormat: { type: "price", precision: 10, minMove: 1e-10 } });
      // dedupe by time (lightweight-charts requires strictly increasing time)
      const m = new Map<number, number>();
      for (const p of points) m.set(Math.floor(p.t), p.price);
      s.setData([...m.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as never, value })));
      chart.timeScale().fitContent();
      cleanup = () => chart.remove();
    });
    return () => { disposed = true; cleanup(); };
  }, [points]);
  if (points.length < 2) return <div className="flex h-[260px] items-center justify-center text-sm text-ink-mute"><span className="flex flex-col items-center gap-2"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 3v18h18M7 15l4-4 3 3 5-6" /></svg>Not enough swap data for a chart yet.</span></div>;
  return <div ref={ref} className="h-[260px] w-full" />;
}
