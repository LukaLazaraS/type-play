"use client";

import { useEffect, useState } from "react";
import { Button } from "./Button";
import type { ButtonLook } from "./ButtonLink";
import { ErrorLine } from "./ErrorLine";

/**
 * Copies one value to the clipboard (the Play wizard's package name, texts, links; 2026-11-22): a small quiet button that
 * says "Copied" for 1.8 s, as wide as its wider word so nothing moves when it flips. `what` names the value for a screen
 * reader ("Copy the package name") and in the announcement ("Copied: the package name"). A browser that refuses the
 * clipboard gets one line under it: the value is on the page, to select by hand.
 */
export function CopyButton({
  value,
  what,
  label = "Copy",
  copiedLabel = "Copied",
  failed = "This browser didn't let us copy: select it and copy it by hand.",
  look = "quiet",
  disabled,
}: {
  value: string;
  /** "the package name": read with the button and in the announcement. */
  what?: string;
  label?: string;
  copiedLabel?: string;
  failed?: string;
  look?: ButtonLook;
  disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 1800);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <span className="copy">
      <Button look={look} size="small" disabled={disabled} aria-label={what ? `${label} ${what}` : undefined} onClick={() => void copy()}>
        <span className="copy__words">
          <span data-on={state !== "copied" || undefined}>{label}</span>
          <span data-on={state === "copied" || undefined} aria-hidden="true">
            {copiedLabel}
          </span>
        </span>
      </Button>
      <span className="sr-only" role="status">
        {state === "copied" ? (what ? `${copiedLabel}: ${what}` : copiedLabel) : ""}
      </span>
      {state === "failed" && <ErrorLine as="span">{failed}</ErrorLine>}
    </span>
  );
}
