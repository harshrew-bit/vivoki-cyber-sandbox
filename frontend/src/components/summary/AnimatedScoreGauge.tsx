"use client";

import React, { useEffect, useState } from "react";

export interface AnimatedScoreGaugeProps {
  score: number;
  maxScore: number;
}

export function AnimatedScoreGauge({
  score,
  maxScore,
}: AnimatedScoreGaugeProps) {
  const safeMax = maxScore > 0 ? maxScore : 100;
  const clampedRatio = Math.max(0, Math.min(1, score / safeMax));
  const [animatedScore, setAnimatedScore] = useState<number>(score);
  const [ringRatio, setRingRatio] = useState<number>(clampedRatio);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      return;
    }
    const reduced =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
        : true;
    if (reduced || score <= 0) {
      return;
    }

    let rafId = 0;
    const duration = 680;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimatedScore(Math.round(score * eased));
      setRingRatio(clampedRatio * eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setAnimatedScore(score);
        setRingRatio(clampedRatio);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [score, clampedRatio]);

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ringRatio);
  const pct = Math.round(clampedRatio * 100);
  const strokeColor =
    pct >= 75
      ? "var(--cv-accent-ink)"
      : pct >= 50
        ? "var(--cv-amber-ink)"
        : "var(--cv-crimson-ink)";

  return (
    <div
      aria-hidden="true"
      className="relative flex h-28 w-28 shrink-0 items-center justify-center rounded-full bg-[var(--cv-surface-muted)] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <svg viewBox="0 0 104 104" className="h-28 w-28 -rotate-90">
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="var(--cv-border-strong)"
          strokeWidth="6.5"
        />
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-2xl font-semibold tracking-tight text-[var(--cv-ink-primary)] tabular-nums">
          {animatedScore}
        </span>
        <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
          / {maxScore}
        </span>
      </div>
    </div>
  );
}
