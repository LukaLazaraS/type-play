import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { Ownership } from "@/components/Ownership";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { TextLink } from "@/components/ui/TextLink";
import { lastRead, readOn, rivals } from "@/content/compare";
import { alternativesDescription, alternativesStructuredData, alternativesTitle, siteImage } from "@/content/seo";
import { site } from "@/content/site";

export const metadata: Metadata = {
  title: alternativesTitle,
  description: alternativesDescription,
  alternates: { canonical: "/alternatives" },
  openGraph: { type: "website", siteName: site.name, locale: "en_US", title: `${alternativesTitle} | ${site.name}`, description: alternativesDescription, url: "/alternatives", images: [siteImage.og] },
  twitter: { card: "summary_large_image", title: `${alternativesTitle} | ${site.name}`, description: alternativesDescription, images: [siteImage.twitter] },
};

/** The hub: one card per rival (what it is, when to pick it, when to pick TypePlay), each to its side-by-side page. */
export default function Alternatives() {
  return (
    <main className="compare-page">
      <JsonLd data={alternativesStructuredData()} />
      <section className="section section--top">
        <h1 className="display display--page compare-page__title">
          TypePlay and <em>the others.</em>
        </h1>
        <p className="lead">
          Which AI maker fits the game you want to make? Each comparison sets TypePlay beside one other, topic by topic, with every fact about
          them taken from their own pages (read on {readOn(lastRead)}) and its source under it. Where they are ahead, we say so.
        </p>
        <div className="compare-page__hub">
          {rivals.map((r) => (
            <article key={r.slug} className="widget compare-page__card" aria-labelledby={`vs-${r.slug}`}>
              <h2 id={`vs-${r.slug}`}>TypePlay vs {r.name}</h2>
              <p className="compare-page__kind">
                {r.name} is {r.kind}.
              </p>
              <p>{r.pickThem}</p>
              <p>{r.pickUs}</p>
              <TextLink href={`/alternatives/${r.slug}`} standalone aria-label={`Compare TypePlay and ${r.name} side by side`}>
                Side by side
              </TextLink>
            </article>
          ))}
        </div>
      </section>

      <Ownership />

      <section className="section" aria-labelledby="start-title">
        <h2 id="start-title" className="title">
          Try it on your own idea.
        </h2>
        <p className="lead">Describe a game in one sentence. Free needs no card, and your first game plays in your browser.</p>
        <div className="compare-page__acts">
          <ButtonLink href="/create">Make a game free</ButtonLink>
          <ButtonLink href="/pricing" look="quiet">
            See pricing
          </ButtonLink>
        </div>
      </section>
    </main>
  );
}
