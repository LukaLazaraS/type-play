import type { Metadata } from "next";
import { Suspense } from "react";
import { SteamClient } from "./SteamClient";

export const metadata: Metadata = { title: "Windows and Steam", robots: { index: false } };

// App builds only (.app.tsx). The game's Windows build and Steam guide (2026-12-15): everything loads in the browser with
// the owner's sign-in (GET /projects/:id/steam), so the page itself is a static shell; the open step is ?step=<id>.
export default function SteamPage() {
  return (
    <Suspense fallback={<main className="droid playwiz" data-app aria-busy="true" />}>
      <SteamClient />
    </Suspense>
  );
}
