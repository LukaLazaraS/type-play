"use client";

import { useCallback, useRef } from "react";

/**
 * Keeps the keyboard in place when a button is swapped for its opposite (Mark as done -> Not done yet, and back): the
 * pressed button leaves the page, so without this the focus falls to the top of the page. `arm()` in the click, `land` as
 * the ref of both buttons; the one that appears after a click takes the focus.
 */
export function useSwapFocus() {
  const armed = useRef(false);
  const arm = useCallback(() => {
    armed.current = true;
  }, []);
  const land = useCallback((el: HTMLElement | null) => {
    if (!el || !armed.current) return;
    armed.current = false;
    el.focus();
  }, []);
  return { arm, land };
}
