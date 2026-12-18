"use client";

import type { FunnelStep } from "@/lib/funnel-steps";

// Records a step of the shop or sign-up journey (Admin → Analytics → "Where
// people drop off"). A random per-browser id lets signed-out visitors be
// counted once per step; nothing the person types is sent. Never throws.

const VID_KEY = "tal.vid";

function visitorId(): string {
  try {
    let v = localStorage.getItem(VID_KEY);
    if (!v) {
      v = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      localStorage.setItem(VID_KEY, v);
    }
    return v;
  } catch {
    return "nostore";
  }
}

/** Fire-and-forget. `reason` is only used for the *_failed steps. */
export function trackStep(step: FunnelStep, reason?: string | null): void {
  try {
    const body = JSON.stringify({ step, reason: reason ?? null, vid: visitorId(), path: location.pathname });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/funnel", new Blob([body], { type: "application/json" }));
    } else {
      void fetch("/api/funnel", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true });
    }
  } catch {
    // telemetry must never get in the way
  }
}
