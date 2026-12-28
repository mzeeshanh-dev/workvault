"use client";

import { useEffect, useState } from "react";
import { Greeting, greetingFor } from "@/lib/time/greeting";

/** Greeting for `timeZone`, refreshed every minute so it changes as the day goes on. */
export function useGreeting(timeZone: string | undefined): Greeting | null {
  const [greeting, setGreeting] = useState<Greeting | null>(null);
  useEffect(() => {
    // Computed on the client only, so server and client render the same markup.
    const update = () => setGreeting(greetingFor(timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [timeZone]);
  return greeting;
}
