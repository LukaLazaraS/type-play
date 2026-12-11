import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminShell } from "./AdminViews";

// The admin panel (apps/server/README.md "Admin panel"): app builds only (.app.tsx), never indexed, linked from nowhere,
// not in the sitemap. The API answers ADMIN_EMAILS only; anyone else sees "No such screen" (AdminShell).
export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  // The shell reads no address; its tabs (usePathname) and the [id] pages each sit in a Suspense of their own.
  return <AdminShell>{children}</AdminShell>;
}
