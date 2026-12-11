import { Suspense } from "react";
import { GameView } from "../../AdminViews";

// Reads the address (params or search) in the browser: a static shell around a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<p aria-busy="true" />}>
      <GameView />
    </Suspense>
  );
}
