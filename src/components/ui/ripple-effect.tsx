"use client";

import { useEffect } from "react";

const TARGETS = 'button:not(:disabled), a[role="button"], [data-ripple]';

/**
 * Adds a material-style ripple to every button when it is pressed. One delegated listener for
 * the whole app, so components need no changes. The ripple is drawn in its own clipped layer
 * (the button's own overflow is untouched, so tooltips still show) and is skipped entirely
 * for users who prefer reduced motion.
 */
export function RippleEffect() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    const onPointerDown = (event: PointerEvent) => {
      if (reduced.matches || event.button !== 0) return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(TARGETS);
      if (!target || target.closest("[data-no-ripple]")) return;

      if (getComputedStyle(target).position === "static") target.style.position = "relative";
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2.2;

      const layer = document.createElement("span");
      layer.className = "ripple-layer";
      const wave = document.createElement("span");
      wave.className = "ripple-wave";
      wave.style.width = wave.style.height = `${size}px`;
      wave.style.left = `${event.clientX - rect.left - size / 2}px`;
      wave.style.top = `${event.clientY - rect.top - size / 2}px`;
      layer.appendChild(wave);
      target.appendChild(layer);
      wave.addEventListener("animationend", () => layer.remove(), { once: true });
      // Safety net if the animation never runs (element hidden mid-press).
      window.setTimeout(() => layer.remove(), 900);
    };

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  return null;
}
