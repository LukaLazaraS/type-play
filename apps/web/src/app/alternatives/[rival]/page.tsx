import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { Address } from "@/components/ui/Address";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { CompareTable, FactList, type CompareRow } from "@/components/ui/CompareTable";
import { Faq } from "@/components/ui/Faq";
import { TextLink } from "@/components/ui/TextLink";
import { answerLines, moving, ours, questions, readOn, rivalBySlug, rivalRead, rivals, sourceLabel, topics, type Fact, type Rival } from "@/content/compare";
import { rivalStructuredData, rivalTitle, siteImage } from "@/content/seo";
import { site } from "@/content/site";

// One page per rival in content/compare.ts, built at deploy; any other address is the 404 (notFound below).
export function generateStaticParams() {
  return rivals.map((r) => ({ rival: r.slug }));
}

type Props = { params: Promise<{ rival: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = rivalBySlug((await params).rival);
  if (!r) return {};
  const title = rivalTitle(r);
  const url = `/alternatives/${r.slug}`;
  return {
    title: { absolute: title },
    description: r.description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: site.name, locale: "en_US", title, description: r.description, url, images: [siteImage.og] },
    twitter: { card: "summary_large_image", title, description: r.description, images: [siteImage.twitter] },
  };
}

const source = (f: Fact) => ({ href: f.url, label: sourceLabel(f.url), read: readOn(f.read) });
const ourSource = (href?: string) => (href ? { href, label: `${site.domain}${href === "/" ? "" : href}` } : undefined);

function rows(r: Rival): CompareRow[] {
  return topics.map((t) => ({
    id: t.id,
    name: t.name,
    cells: [
      { text: ours[t.id].text, source: ourSource(ours[t.id].href) },
      { text: r.facts[t.id].text, source: source(r.facts[t.id]) },
    ],
  }));
}

export default async function RivalPage({ params }: Props) {
  const r = rivalBySlug((await params).rival);
  if (!r) notFound();
  const others = rivals.filter((o) => o.slug !== r.slug);
  const read = readOn(rivalRead(r));
  return (
    <main className="compare-page">
      <JsonLd data={rivalStructuredData(r)} />
      <section className="section section--top">
        <h1 className="display display--page compare-page__title">
          {/* The name's last letter and the full stop never part (a long name at 200% text breaks before them, never
              leaving the stop alone). */}
          TypePlay vs{" "}
          <em>
            {r.name.slice(0, -1)}
            <span className="compare-page__end">{r.name.slice(-1)}.</span>
          </em>
        </h1>
        <p className="lead">{r.lead}</p>
        <p className="compare-page__checked">
          {r.name}&apos;s facts checked on its own pages on {read}, each with its source.
        </p>
        <div className="compare-page__acts">
          <ButtonLink href="/create">Make a game free</ButtonLink>
          <ButtonLink href="/pricing" look="quiet">
            See pricing
          </ButtonLink>
        </div>
      </section>

      <section className="section" aria-labelledby="pick-title">
        <h2 id="pick-title" className="title">
          Which to pick.
        </h2>
        <div className="compare-page__picks">
          <section className="widget compare-page__card" aria-labelledby="ahead-title">
            <h3 id="ahead-title">Where {r.name} is ahead</h3>
            <p className="compare-page__pick">{r.pickThem}</p>
            <FactList items={r.ahead.map((f) => ({ text: f.text, source: source(f) }))} />
          </section>
          <section className="widget compare-page__card" aria-labelledby="behind-title">
            <h3 id="behind-title">Where TypePlay is ahead</h3>
            <p className="compare-page__pick">{r.pickUs}</p>
            <FactList items={r.behind.map((text) => ({ text }))} />
          </section>
        </div>
      </section>

      <section className="section" aria-labelledby="side-title">
        <h2 id="side-title" className="title">
          Side by side.
        </h2>
        <p className="lead">
          {r.name}&apos;s facts come from its own pages, read on {read}; each has its page under it. Ours come from our own site.
          Prices are in US dollars, before tax.
        </p>
        <CompareTable id="compare" caption={`TypePlay and ${r.name}, topic by topic, each fact with its source`} columns={[site.name, r.name]} rows={rows(r)} />
      </section>

      <section className="section" aria-labelledby="move-title">
        <h2 id="move-title" className="title">
          {moving.title(r.name)}
        </h2>
        <p className="lead">{moving.lead(r.name)}</p>
        <div className="widget compare-page__card">
          <FactList ordered items={moving.steps.map((text) => ({ text }))} />
        </div>
      </section>

      <section className="section" aria-labelledby="faq-title">
        <h2 id="faq-title" className="title">
          Questions.
        </h2>
        <Faq
          blocks
          items={questions(r).map((q) => ({
            q: q.q,
            a: <FactList items={answerLines(r, q).map((l) => ({ text: l.text, source: l.fact ? source(l.fact) : ourSource(l.ours?.href) }))} />,
          }))}
        />
      </section>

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

      <section className="section" aria-labelledby="more-title">
        <h2 id="more-title" className="title">
          More comparisons.
        </h2>
        <ul className="compare-page__more">
          {others.map((o) => (
            <li key={o.slug}>
              <TextLink href={`/alternatives/${o.slug}`} standalone>
                TypePlay vs {o.name}
              </TextLink>
            </li>
          ))}
          <li>
            <TextLink href="/alternatives" standalone>
              All comparisons
            </TextLink>
          </li>
        </ul>
        <p className="lead lead--after">
          Something here out of date? Tell us at{" "}
          <TextLink href={`mailto:${site.email}`}>
            <Address value={site.email} />
          </TextLink> and we&apos;ll check it again.
        </p>
      </section>
    </main>
  );
}
