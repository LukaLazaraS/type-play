"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * A wizard's open step, from its address (?step=<id>). Without one the page opens on the first step not done, and once
 * the wizard's state has loaded that step is written into the address (history.replaceState, which Next's router follows
 * for useSearchParams: no history entry, no scroll, no trip to the server, so the page's title stays). So a step
 * turning done while the user is on it (Mark as done, a saved key, a finished build) never swaps the step under them and
 * drops the keyboard to the top of the page: only Next, Back and the step list move them.
 *
 * `firstOpen` is the first step not done, or null while the state is still loading (then `fallback` shows).
 */
export function useOpenStep<S extends string>(path: string, isStep: (s: string | null) => s is S, firstOpen: S | null, fallback: S): S {
  const search = useSearchParams();
  const asked = search.get("step");
  const valid = isStep(asked) ? asked : null;
  // The step being written into the address, so a state change before the address catches up doesn't write another.
  const pinning = useRef<S | null>(null);
  useEffect(() => {
    if (valid) {
      pinning.current = null;
      return;
    }
    if (!firstOpen || pinning.current) return;
    pinning.current = firstOpen;
    const q = new URLSearchParams(search.toString());
    q.set("step", firstOpen);
    window.history.replaceState(null, "", `${path}?${q.toString()}`);
  }, [valid, firstOpen, path, search]);
  return valid ?? firstOpen ?? fallback;
}
