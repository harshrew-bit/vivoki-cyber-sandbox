"use client";

import { useEffect } from "react";

/**
 * Throttled cursor ambient glow (--mx/--my) and interactive card spotlight (--card-mx/--card-my)
 * without triggering React re-renders. Automatically disabled under prefers-reduced-motion.
 */
export function PointerAtmosphere() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const reducedQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (reducedQuery?.matches) {
      return;
    }

    let rafId: number | null = null;
    let latestEvent: PointerEvent | null = null;

    const flush = () => {
      rafId = null;
      const ev = latestEvent;
      if (!ev) {
        return;
      }

      const root = document.documentElement;
      root.style.setProperty("--mx", `${ev.clientX}px`);
      root.style.setProperty("--my", `${ev.clientY}px`);

      const target = ev.target instanceof Element ? ev.target : null;
      const card = target?.closest(".cv-card-interactive");
      if (card instanceof HTMLElement) {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--card-mx", `${ev.clientX - rect.left}px`);
        card.style.setProperty("--card-my", `${ev.clientY - rect.top}px`);
      }
    };

    const handlePointerMove = (ev: PointerEvent) => {
      if (reducedQuery?.matches) {
        return;
      }
      latestEvent = ev;
      if (rafId === null && typeof window.requestAnimationFrame === "function") {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      if (rafId !== null && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return null;
}
