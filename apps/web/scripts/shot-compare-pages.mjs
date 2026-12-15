// The comparison pages and /llms.txt (2026-12-15, PLAN.md "Better than the competitors" row 11), on a stack of its own
// (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free), so the local site and other
// runs are never touched. Not to be confused with shot-compare.mjs (every page before and after a change).
// Build the API first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-compare-pages.mjs [outDir]
// As served: /alternatives and each /alternatives/<rival> answer 200 with their title, description, canonical address,
// link preview and structured data (WebPage or CollectionPage, BreadcrumbList), every rival's facts in its table each
// with its source link and day; an unknown rival is a 404; sitemap.xml lists them all; /llms.txt is Markdown text with
// the plans and every comparison; the footer links the hub. Then every page at 280, 320 and 390 px (touch) and on a
// computer, at 100% and 200% text, with the real data and with break-ui's worst case (a long rival name, a long fact, a
// long source address): nothing wider than the screen, nothing cut off or past its card, no word broken inside that would
// fit its line, no punctuation alone. Only failures print, then the count. Shots, frames and contact sheets (at most 960
// px wide) in .impeccable/review/compare-pages/.
import { chromium } from "playwright";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { brokenWords, cutParts, doubleText, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const out = process.argv[2] ?? join(root, ".impeccable/review/compare-pages");
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  if (!ok) console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
};

// The rivals as the data file has them (its slugs and names), read from the file itself: this script runs in plain Node.
const compareTs = readFileSync(join(root, "apps/web/src/content/compare.ts"), "utf8");
const RIVALS = [...compareTs.matchAll(/slug: "([a-z0-9-]+)",\s*name: "([^"]+)"/g)].map((m) => ({ slug: m[1], name: m[2] }));
const PAGES = [{ path: "/alternatives", name: "hub" }, ...RIVALS.map((r) => ({ path: `/alternatives/${r.slug}`, name: r.slug, rival: r }))];

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function meta(html, key) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = tag.match(/\b(?:name|property)="([^"]*)"/i)?.[1];
    if (k === key) return decode(tag.match(/\bcontent="([^"]*)"/i)?.[1] ?? "");
  }
  return null;
}
const jsonLd = (html) =>
  [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try {
      return JSON.parse(m[1]);
    } catch {
      return null;
    }
  });
const types = (data) => (data?.["@graph"] ?? [data]).map((n) => n?.["@type"]);

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "frames"), { recursive: true });
const ports = await useOwnStack("comparepages", 3);
const browser = await chromium.launch({ channel: "msedge", headless: true });
let stack = null;
const frames = [];
try {
  stack = await startStack("comparepages", ports);
  const { base } = stack;

  // ---- As served -------------------------------------------------------------------------------------------------
  for (const p of PAGES) {
    const res = await fetch(base + p.path);
    const html = await res.text();
    check(`${p.path}: 200`, res.status === 200, String(res.status));
    const title = decode(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    const canonical = html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]*)"/i)?.[1] ?? "";
    check(`${p.path}: canonical is itself`, canonical === `https://typeplay.app${p.path}`, canonical);
    check(`${p.path}: description`, (meta(html, "description") ?? "").length > 60, meta(html, "description"));
    check(`${p.path}: link preview (og:title, og:image)`, !!meta(html, "og:title") && !!meta(html, "og:image"), `${meta(html, "og:title")} / ${meta(html, "og:image")}`);
    check(`${p.path}: indexable`, !/noindex/i.test(meta(html, "robots") ?? ""), meta(html, "robots"));
    const ld = jsonLd(html);
    const all = ld.flatMap(types);
    check(`${p.path}: structured data parses`, ld.length > 0 && ld.every(Boolean), String(ld.length));
    check(`${p.path}: BreadcrumbList and ${p.rival ? "WebPage" : "CollectionPage"}`, all.includes("BreadcrumbList") && all.includes(p.rival ? "WebPage" : "CollectionPage"), all.join(","));
    if (p.rival) {
      check(`${p.path}: title for "${p.rival.name} alternative" and "TypePlay vs ${p.rival.name}"`, title === `${p.rival.name} alternative: TypePlay vs ${p.rival.name}`, title);
      const sources = (html.match(/Checked <!-- -->|Checked /g) ?? []).length;
      check(`${p.path}: a source under every fact (${sources})`, sources >= 10 + 2, String(sources));
      check(`${p.path}: links to /create`, html.includes('href="/create"'));
      // Its questions: FAQPage in the structured data, every question and answer also on the page (Google's rule).
      const faq = ld.flatMap((d) => d?.["@graph"] ?? [d]).find((n) => n?.["@type"] === "FAQPage");
      const qs = faq?.mainEntity ?? [];
      const text = decode(html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
      const flat = (t) => t.replace(/\s+/g, " ");
      check(`${p.path}: FAQPage with 3 to 5 questions (${qs.length})`, qs.length >= 3 && qs.length <= 5, String(qs.length));
      const esc = p.rival.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const parts = (a) => a.split(new RegExp(` (?=(?:TypePlay|${esc})(?:, on [^:]+)?: )`));
      const unseen = qs.filter((q) => !text.includes(flat(q.name)) || !parts(q.acceptedAnswer.text).every((part) => text.includes(flat(part))));
      check(`${p.path}: every FAQ question and answer is on the page`, unseen.length === 0, unseen.map((q) => q.name).join("; "));
      check(`${p.path}: "Moving from ${p.rival.name}." section`, text.includes(`Moving from ${p.rival.name}.`));
      check(`${p.path}: the checked date in the lead`, /class="compare-page__checked"/.test(html));
    } else {
      check(`${p.path}: links every comparison`, RIVALS.every((r) => html.includes(`href="/alternatives/${r.slug}"`)), "");
    }
    check(`${p.path}: the footer links the hub`, html.includes('href="/alternatives"'));
  }
  const missing = await fetch(`${base}/alternatives/not-a-rival`);
  check("/alternatives/not-a-rival: 404", missing.status === 404, String(missing.status));
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  check("sitemap.xml lists every comparison page", PAGES.every((p) => sitemap.includes(`<loc>https://typeplay.app${p.path}</loc>`)), "");
  const llmsRes = await fetch(`${base}/llms.txt`);
  const llms = await llmsRes.text();
  check("/llms.txt: 200, plain text", llmsRes.status === 200 && (llmsRes.headers.get("content-type") ?? "").startsWith("text/plain"), `${llmsRes.status} ${llmsRes.headers.get("content-type")}`);
  check("/llms.txt: H1, summary, plans and every comparison", llms.startsWith("# TypePlay\n\n> ") && /Medium \$\d+/.test(llms) && RIVALS.every((r) => llms.includes(`/alternatives/${r.slug})`)), llms.slice(0, 60));

  // ---- Every page at every shape and text size, the real data and the worst case --------------------------------------
  const SHAPES = [
    ["280", { width: 280, height: 653 }, true],
    ["320", { width: 320, height: 568 }, true],
    ["390", { width: 390, height: 844 }, true],
    ["computer", { width: 1440, height: 900 }, false],
  ];
  // break-ui's worst case, put into the page as the data would put it: a long rival name in the title and the table's
  // head, a long fact, a long source address (broken only at its own places, as ui/Address.tsx breaks it).
  const worst = () => {
    const name = "Supercalifragilistic Game Studio Pro Max Deluxe Edition";
    // The title keeps its markup: the name's last letter and the full stop in one unbreakable piece.
    const em = document.querySelector("h1 em");
    if (em) em.innerHTML = `${name.slice(0, -1)}<span class="compare-page__end">${name.slice(-1)}.</span>`;
    const col = document.querySelectorAll(".compare__col")[1];
    if (col) col.textContent = name;
    document.querySelectorAll(".compare__who").forEach((w, i) => i % 2 && (w.textContent = name));
    const cell = document.querySelectorAll(".compare__cell .compare__text")[3];
    if (cell)
      cell.textContent =
        "Indie Dev $15 a month (100,000 credits), 10x Dev $30 (300,000), Pro $50 (1,000,000), Scale $100 (2,000,000), Enterprise on request with a custom contract, single sign-on, audit logs and a dedicated success manager for every team.";
    const src = document.querySelector(".compare__cell .compare__source .address");
    if (src) {
      const url = "very-long-subdomain.example-game-maker.com/legal/terms-of-service-and-acceptable-use-policy";
      src.className = "address address--flow";
      src.innerHTML = url.split(/(?<=\/)|(?=\.[a-z])/).join("<wbr>");
    }
    const card = document.querySelector(".compare-page__card h2, .compare-page__card h3");
    if (card) card.textContent = `TypePlay vs ${name}`;
  };
  let renders = 0;
  for (const [label, viewport, touch] of SHAPES) {
    const ctx = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true } : {}), locale: "en-US" });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => check(`${label}: no page error`, false, e.message));
    for (const p of PAGES) {
      for (const state of ["real", "worst"]) {
        for (const large of [false, true]) {
          await page.goto(base + p.path, { waitUntil: "networkidle" });
          await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none")));
          if (state === "worst") await page.evaluate(worst);
          if (large) await doubleText(page);
          await page.waitForTimeout(100);
          const tag = `${label}-${large ? 200 : 100}-${p.name}-${state}`;
          const wide = await wideParts(page);
          check(`${tag}: nothing wider than the screen`, wide.width <= wide.screen && !wide.parts.length, `${wide.width}px: ${wide.parts.join(", ")}`);
          // A heading's word never split, even one longer than its line (validation r1: "Roseb / ud AI" at 200% text): the
          // headings shrink for large text instead (globals.css "comparepage"). The worst case's 20-letter word may.
          const broken = (await brokenWords(page)).filter((w) => !w.includes("(longer than its line)") || w.includes("(lone punctuation)") || (state === "real" && /" in h[1-3](?:[.\s]|$)/.test(w)));
          check(`${tag}: no word broken inside, no punctuation alone`, broken.length === 0, broken.join(", "));
          // The table's header row reads down as screen-reader-only words on a phone (clipped on purpose, as .sr-only).
          const cut = await cutParts(page, "main", "svg, .compare__head");
          check(`${tag}: nothing cut off or past its card`, cut.length === 0, cut.join(", "));
          renders++;
          if (state === "real" || p.name === "hub" || p.name === RIVALS[0].slug) await pageFrames(page, tag);
        }
      }
    }
    // /llms.txt opens in the browser as text.
    await page.goto(`${base}/llms.txt`);
    check(`${label}: /llms.txt reachable in the browser`, ((await page.textContent("body")) ?? "").includes("# TypePlay"));
    await ctx.close();
  }
  check(`every page rendered (${renders} screens)`, renders === SHAPES.length * PAGES.length * 4, String(renders));

  // ---- Contact sheets (at most 960 px wide): one per page, shape and text size, its screens in order -----------------
  const sheet = async (name, picked, perRow) => {
    if (!picked.length) return;
    const w = Math.floor((944 - (perRow - 1) * 8) / perRow);
    const per = perRow * 2;
    for (let part = 0; part * per < picked.length; part++) {
      const group = picked.slice(part * per, (part + 1) * per);
      const pg = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const imgs = group.map((s) => `<figure><img src="data:image/png;base64,${readFileSync(s.path).toString("base64")}" style="width:${w}px"><figcaption>${s.name}</figcaption></figure>`).join("");
      await pg.setContent(`<body style="margin:0;padding:8px;background:#111;color:#ddd;font:11px system-ui;display:flex;flex-wrap:wrap;gap:8px;width:944px">${imgs}<style>figure{margin:0}img{display:block}</style></body>`);
      await pg.screenshot({ path: join(out, `sheet-${name}-${part + 1}.png`), fullPage: true });
      await pg.close();
    }
  };
  for (const old of readdirSync(out).filter((n) => n.startsWith("sheet-"))) rmSync(join(out, old));
  const tags = [...new Set(frames.map((f) => f.tag))];
  for (const tag of tags) await sheet(tag, frames.filter((f) => f.tag === tag), tag.startsWith("computer") ? 2 : 4);
} catch (e) {
  console.log("FAIL (stopped):", String(e?.message ?? e).split("\n")[0]);
  console.log("site log:", stack?.siteLog?.().slice(-1500));
  results.push({ name: "stopped", ok: false });
} finally {
  await browser.close().catch(() => {});
  stack?.stop();
}

/** The page cut in screens (at most 24), for the contact sheets. */
async function pageFrames(page, tag) {
  const screen = page.viewportSize();
  const tall = Math.min(16000, await page.evaluate(() => document.documentElement.scrollHeight));
  try {
    await page.setViewportSize({ width: screen.width, height: tall });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    const n = Math.min(24, Math.ceil(tall / screen.height));
    for (let i = 0; i < n; i++) {
      const y = i * screen.height;
      const height = Math.min(screen.height, tall - y);
      if (height < 1) break;
      const path = join(out, "frames", `${tag}-${i + 1}.png`);
      await page.screenshot({ path, clip: { x: 0, y, width: screen.width, height } });
      frames.push({ tag, name: `${tag} ${i + 1}/${n}`, path });
    }
  } finally {
    await page.setViewportSize(screen);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; shots and contact sheets in ${out}`);
process.exit(failed.length ? 1 : 0);
