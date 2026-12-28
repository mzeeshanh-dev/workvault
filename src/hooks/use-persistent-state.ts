"use client";

import { useCallback, useEffect, useState } from "react";

const PREFIX = "workvault:";

/**
 * `useState` remembered in localStorage (per browser), for small UI preferences such as the
 * last project picked. Never use it for anything sensitive.
 */
export function usePersistentState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(initial);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(PREFIX + key);
      if (stored !== null) setValue(JSON.parse(stored) as T);
    } catch {
      // Storage disabled or corrupt: keep the initial value.
    }
  }, [key]);

  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        window.localStorage.setItem(PREFIX + key, JSON.stringify(next));
      } catch {
        // Ignore quota / private-mode errors; the value still applies for this session.
      }
    },
    [key]
  );

  return [value, set];
}
