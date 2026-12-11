import { Suspense } from "react";
import { GamesView } from "../AdminViews";

// Its filters come from the address (?owner=) and load in the browser after the admin check: no instant shell to
// validate, as the id pages.
export const instant = false;

// Reads the address (params or search) in the browser: a static shell around a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<p aria-busy="true" />}>
      <GamesView />
    </Suspense>
  );
}
