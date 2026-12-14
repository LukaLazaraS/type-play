"use client";

import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { appstore } from "@/content/appstore";

/** One value to paste into App Store Connect: its name, the value as Apple wants it, and Copy (the Play wizard's row). */
export function Paste({ label, value, shown, empty = appstore.console.noValue }: { label: string; value: string | null; shown?: ReactNode; empty?: string }) {
  return (
    <div className="playwiz__paste">
      <span className="field-hint">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
      {value ? (
        <>
          <span className="playwiz__value">{shown ?? value}</span>
          <span className="playwiz__paste-actions">
            <CopyButton value={value} what={appstore.copyWhat(label)} />
          </span>
        </>
      ) : (
        <span className="field-hint">{empty}</span>
      )}
    </div>
  );
}
