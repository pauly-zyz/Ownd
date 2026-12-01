"use client";
import { useEffect, useRef } from "react";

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
        layout: { background: { type: ColorType.Solid, color: "#ffffff" }, textColor: "#6b6b7b" },
        grid: { vertLines: { color: "#f1f0ea" }, horzLines: { color: "#f1f0ea" } },
        rightPriceScale: { borderColor: "#e6e4dc" },
        timeScale: { borderColor: "#e6e4dc", timeVisible: true },
        autoSize: true,
      });
      const s = chart.addLineSeries({ color: "#4f46e5", lineWidth: 2, priceFormat: { type: "price", precision: 10, minMove: 1e-10 } });
      // dedupe by time (lightweight-charts requires strictly increasing time)
      const m = new Map<number, number>();
      for (const p of points) m.set(Math.floor(p.t), p.price);
      s.setData([...m.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as never, value })));
      chart.timeScale().fitContent();
      cleanup = () => chart.remove();
    });
    return () => { disposed = true; cleanup(); };
  }, [points]);
  if (points.length < 2) return <div className="flex h-[260px] items-center justify-center text-sm text-ink-mute">Not enough swap data for a chart yet.</div>;
  return <div ref={ref} className="h-[260px] w-full" />;
}
