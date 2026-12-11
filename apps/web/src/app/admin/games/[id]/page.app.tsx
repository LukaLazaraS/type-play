import { Suspense } from "react";
import { GameView } from "../../AdminViews";

// An id page loaded in the browser after the admin check: no instant (prefetched) shell to validate, as /explore and
// /play/[id] say too.
export const instant = false;

// Reads the address (params or search) in the browser: a static shell around a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<p aria-busy="true" />}>
      <GameView />
    </Suspense>
  );
}
