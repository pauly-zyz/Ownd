"use client";
import { useEffect } from "react";

/** Nudges the throttled public indexer tick once per browser session (keeps duplicate detection fresh). */
export function IndexerPing() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem("ownd:tick")) return;
      sessionStorage.setItem("ownd:tick", "1");
    } catch {
      /* storage unavailable: still ping once */
    }
    fetch("/api/index/tick", { method: "POST", keepalive: true }).catch(() => undefined);
  }, []);
  return null;
}
