"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface SlidingIndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
  ready: boolean;
}

const INITIAL_RECT: SlidingIndicatorRect = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  ready: false,
};

/**
 * Tracks the active item inside a horizontal or wrapping segmented control
 * to drive an animated sliding highlight pill. Falls back gracefully (`ready: false`)
 * during SSR or test environments like jsdom where layout geometry is zero.
 */
export function useSlidingIndicator(activeKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [rect, setRect] = useState<SlidingIndicatorRect>(INITIAL_RECT);

  const registerItem = useCallback(
    (key: string) => (node: HTMLElement | null) => {
      if (node) {
        itemRefs.current.set(key, node);
      } else {
        itemRefs.current.delete(key);
      }
    },
    [],
  );

  const measure = useCallback(() => {
    const activeEl = itemRefs.current.get(activeKey);
    if (!activeEl || activeEl.offsetWidth === 0 || activeEl.offsetHeight === 0) {
      setRect((prev) => (prev.ready ? INITIAL_RECT : prev));
      return;
    }

    const next: SlidingIndicatorRect = {
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      ready: true,
    };

    setRect((prev) =>
      prev.ready === next.ready &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, [activeKey]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => measure());
      observer.observe(container);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return { containerRef, registerItem, indicator: rect };
}
