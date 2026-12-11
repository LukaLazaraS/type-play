import { Suspense } from "react";
import { GamesView } from "../AdminViews";

// Reads the address (params or search) in the browser: a static shell around a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<p aria-busy="true" />}>
      <GamesView />
    </Suspense>
  );
}
