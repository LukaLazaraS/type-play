import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { site } from "@/content/site";
import { Address } from "@/components/ui/Address";

export function Footer() {
  return (
    <footer className="footer">
      <div>
        <Wordmark />
        <wbr />
        {/* Each of the home page's games began as one message; five of the fourteen are two sentences (content/games.ts). */}
        <span className="footer__line">Real games, each started from one message.</span>
      </div>
      <nav aria-label="Legal">
        <Link href="/pricing">Pricing</Link>
        <Link href="/alternatives">Compare</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/refunds">Refunds</Link>
        {/* At large text on a narrow phone the address breaks after the @ first. */}
        <a href={`mailto:${site.email}`}>
          <Address value={site.email} />
        </a>
        {site.phone && <a href={`tel:${site.phone.replace(/[^\d+]/g, "")}`}>{site.phone}</a>}
        {/* Fazier's free launch: its own badge, hot-linked so Fazier auto-detects it, at least 120px wide, homepage or
            footer (Fazier Help Center, "How to embed Fazier badge", read 2026-12-21; docs/launch/marketing-ready-2026-12-18.md §2). */}
        <a className="footer__badge" href="https://fazier.com" target="_blank" rel="noopener">
          {/* eslint-disable-next-line @next/next/no-img-element -- Fazier's own badge URL is what it detects */}
          <img
            src="https://fazier.com/api/v1/public/badges/launch_badges.svg?badge_type=featured&theme=dark"
            alt="Featured on Fazier"
            width={120}
            height={28}
            loading="lazy"
          />
        </a>
      </nav>
    </footer>
  );
}
