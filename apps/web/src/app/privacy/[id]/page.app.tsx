import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Address, withAddresses } from "@/components/ui/Address";
import { TextLink } from "@/components/ui/TextLink";
import { play } from "@/content/play";
import { publicPrivacy, UNAVAILABLE } from "@/lib/public";

/** "12 Nov 2026", the UTC day, as the share pages say dates. */
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// App builds only (.app.tsx), like the API it reads. TypePlay's hosted privacy policy of one Android game (the Play
// wizard, 2026-11-22): public, no sign-in, never in search or the sitemap, shaped like the site's own legal pages. Only
// while its owner has it on and the server offers it (PLAY_PRIVACY_PAGES=1); a real 404 otherwise, so a page turned off
// is gone at once. It shows only what the owner typed for it, with the app's name and package name.
export const instant = false;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const page = await publicPrivacy(id);
  const robots = { index: false, follow: false };
  if (page === UNAVAILABLE) return { title: play.privacyPage.notFound, robots };
  if (!page) return { title: play.privacyPage.notFound, robots };
  return { title: play.privacyPage.title(page.appName), robots };
}

export default async function HostedPrivacy({ params }: Props) {
  const { id } = await params;
  const page = await publicPrivacy(id);
  if (!page) notFound();
  if (page === UNAVAILABLE) {
    return (
      <main>
        <article className="widget sheet">
          <h1 className="title">{play.privacyPage.unavailable}</h1>
        </article>
      </main>
    );
  }
  const t = play.privacyPage;
  const updated = Number.isFinite(Date.parse(page.updatedAt)) ? day.format(new Date(page.updatedAt)) : null;
  return (
    <main>
      <article className="widget sheet">
        <h1 className="title">{t.title(page.appName)}</h1>
        {updated && <div className="updated">{t.updated(updated)}</div>}
        <p className="intro">{withAddresses(t.who(page.developer, page.packageName))}</p>
        {page.text
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p, i) => (
            <p key={i}>{withAddresses(p)}</p>
          ))}
        <p>
          {t.contact}{" "}
          <TextLink href={`mailto:${page.email}`}>
            <Address value={page.email} />
          </TextLink>
        </p>
        <p className="updated">{t.made}</p>
      </article>
    </main>
  );
}
