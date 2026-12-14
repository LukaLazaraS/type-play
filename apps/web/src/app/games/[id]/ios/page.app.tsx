import type { Metadata } from "next";
import { Suspense } from "react";
import { IosClient } from "./IosClient";

export const metadata: Metadata = { title: "App Store", robots: { index: false } };

// App builds only (.app.tsx). The game's App Store wizard (2026-12-14, docs/ios-export-design.md §16): everything loads in
// the browser with the owner's sign-in (GET /projects/:id/appstore), so the page itself is a static shell; the open step
// is ?step=<id>.
export default function IosWizardPage() {
  return (
    <Suspense fallback={<main className="droid playwiz" data-app aria-busy="true" />}>
      <IosClient />
    </Suspense>
  );
}
