import { MarketingView } from "../AdminViews";

// Every admin page loads its content in the browser after the admin check (AdminShell): no instant shell to validate.
export const instant = false;

export default function Page() {
  return <MarketingView />;
}
