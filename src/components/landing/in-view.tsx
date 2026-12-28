"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * Marks its children `data-in="true"` once they are a third into the viewport (one time).
 * Drives the highlighter marks; nothing is hidden before that, so content never depends on it.
 */
export function InView({ as: Tag = "div", className, children }: { as?: "div" | "ol" | "ul"; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -30% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return React.createElement(Tag, { ref, className, "data-in": inView ? "true" : "false" }, children);
}
