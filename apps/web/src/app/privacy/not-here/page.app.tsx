import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { play } from "@/content/play";

export const metadata: Metadata = { title: play.privacyPage.notFound };

// Where the proxy sends a game's hosted privacy page that is off, never turned on, or not a game id
// (src/proxy.app.ts). Prerendered as the not-found page with a real 404 status, which the streamed
// /privacy/<id> page can't set. The hyphen keeps it apart from game ids (lowercase letters and digits only).
export default function PrivacyNotHere() {
  notFound();
}
