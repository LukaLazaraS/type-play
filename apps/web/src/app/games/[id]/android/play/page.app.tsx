import type { Metadata } from "next";
import { Suspense } from "react";
import { PlayClient } from "./PlayClient";

export const metadata: Metadata = { title: "Google Play", robots: { index: false } };

// App builds only (.app.tsx). The game's Google Play wizard (2026-11-22): everything loads in the browser with the
// owner's sign-in (GET /projects/:id/play), so the page itself is a static shell; the open step is ?step=<id>.
export default function PlayWizardPage() {
  return (
    <Suspense fallback={<main className="droid playwiz" data-app aria-busy="true" />}>
      <PlayClient />
    </Suspense>
  );
}
