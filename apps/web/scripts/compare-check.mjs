// The comparison pages' and /llms.txt's numbers and sources (part of `npm run check`; a sibling of numbers-check.mjs,
// which holds site.ts to the API). Fails when:
//   - a page file (app/alternatives/**, ui/CompareTable.tsx, app/llms.txt/route.ts, content/llms.ts) has a number typed
//     into its words: every number they show comes from content/site.ts or content/compare.ts;
//   - content/compare.ts has a number outside a rival's sourced fact (TypePlay's own come from site.ts by ${...});
//   - a rival fact lacks its source (https, on the rival's own domain) or the day it was read (yyyy-mm-dd, not ahead);
//   - a number in what the pages and llms.txt say (rendered from the same data) isn't site.ts's or the fact's own;
//   - our plans in llms.txt or the comparison table differ from the API's plan list (apps/server/src/credits/credits.ts);
//   - a title or description is longer than search shows (content/seo.ts TITLE_MAX, DESCRIPTION_MAX).
// A fact read more than RECHECK_DAYS ago is named (not failed): prices and terms change, recheck it on its page.
// No server, no browser:
//   node --experimental-strip-types apps/web/scripts/compare-check.mjs
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const web = join(import.meta.dirname, "..");
// The site's modules import each other as Next does ("./site", "@/content/site"); Node wants the file's own name.
const hook = `
const src = ${JSON.stringify(pathToFileURL(join(web, "src") + "/").href)};
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("@/")) spec = src + spec.slice(2);
  try {
    return await next(spec, ctx);
  } catch (e) {
    if ((spec.startsWith(".") || spec.startsWith("file:")) && !/\\.[cm]?[jt]sx?$/.test(spec)) return next(spec + ".ts", ctx);
    throw e;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const { moving, ours, questions, rivals, topics } = await import("../src/content/compare.ts");
const { llmsText } = await import("../src/content/llms.ts");
const { credits, plans, site } = await import("../src/content/site.ts");
const { rivalTitle, alternativesTitle, alternativesDescription, TITLE_MAX, DESCRIPTION_MAX } = await import("../src/content/seo.ts");
const { PLAN_CREDITS, PLAN_PRICE_CENTS, PLANS } = await import("../../server/src/credits/credits.ts");

const RECHECK_DAYS = 90;
let failures = 0;
const ok = (cond, what, got) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}${cond ? "" : `: ${got}`}`);
  if (!cond) failures++;
};

// ---- 1. No number typed into the pages' words -----------------------------------------------------------------------
// "2D" and "3D" are names, not numbers.
const NUMBER = /\d/;
const hasNumber = (text) => NUMBER.test(text.replace(/\b[23]D\b/g, ""));
/** Not words a reader sees: a response's headers ("charset=utf-8") and a .replace()'s pattern words ("and $1"). */
const machine = (node) => {
  const call = node.parent;
  if (call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === "replace") return true;
  for (let p = node.parent; p; p = p.parent) if (ts.isPropertyAssignment(p) && p.name.getText() === "headers") return true;
  return false;
};
/** Every piece of words in a file: string literals, a template's fixed parts, JSX text; not imports, not comments. */
function words(file) {
  const text = readFileSync(join(web, file), "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node))
      if (!machine(node)) found.push({ node, text: node.text ?? node.getText() });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { sf, found };
}
const line = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;

const PAGE_FILES = ["src/app/alternatives/page.tsx", "src/app/alternatives/[rival]/page.tsx", "src/components/ui/CompareTable.tsx", "src/components/ui/Faq.tsx", "src/app/llms.txt/route.ts", "src/content/llms.ts"];
for (const file of PAGE_FILES) {
  const { sf, found } = words(file);
  const typed = found.filter((w) => hasNumber(w.text)).map((w) => `line ${line(sf, w.node)} "${w.text.trim().slice(0, 50)}"`);
  ok(typed.length === 0, `${file}: no number typed into its words`, typed.join("; "));
}

// compare.ts: a number only inside a rival's sourced fact ({ text, url, read }), or as a fact's address or day.
{
  const file = "src/content/compare.ts";
  const { sf, found } = words(file);
  const inFact = (node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isObjectLiteralExpression(p)) {
        const keys = p.properties.map((x) => x.name?.getText());
        if (keys.includes("url") && keys.includes("read") && keys.includes("text")) return true;
      }
    }
    return false;
  };
  const outside = found
    .filter((w) => hasNumber(w.text) && !/^\d{4}-\d{2}-\d{2}$/.test(w.text) && !/^https:\/\//.test(w.text) && !inFact(w.node))
    // The date helpers' own words ("T00:00:00Z", "en-GB").
    .filter((w) => !/^T00:00:00Z$|^en-GB$/.test(w.text))
    .map((w) => `line ${line(sf, w.node)} "${w.text.trim().slice(0, 50)}"`);
  ok(outside.length === 0, `${file}: every number is a rival's sourced fact (ours come from site.ts)`, outside.join("; "));
}

// ---- 2. Every rival fact has its source and its day -----------------------------------------------------------------
const today = new Date().toISOString().slice(0, 10);
const stale = [];
for (const r of rivals) {
  const hosts = [r.domain, ...(r.hosts ?? [])];
  const facts = [
    ...topics.map((t) => [t.id, r.facts[t.id]]),
    ...r.ahead.map((f, i) => [`ahead ${i + 1}`, f]),
    ...Object.entries(r.more ?? {}).flatMap(([q, fs]) => fs.map((f, i) => [`question ${q} ${i + 1}`, f])),
  ];
  const bad = [];
  for (const [id, f] of facts) {
    if (!f || typeof f.text !== "string" || !f.text.trim()) {
      bad.push(`${id}: no fact`);
      continue;
    }
    let host = "";
    try {
      const u = new URL(f.url);
      host = u.protocol === "https:" ? u.hostname.replace(/^www\./, "") : "";
    } catch {}
    if (!host || !hosts.some((h) => host === h || host.endsWith(`.${h}`))) bad.push(`${id}: source "${f.url}" is not ${r.name}'s own https page`);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(f.read ?? "") ? new Date(`${f.read}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== f.read) bad.push(`${id}: day read "${f.read}" is not a date`);
    else if (f.read > today) bad.push(`${id}: read ${f.read}, after today`);
    else if ((Date.parse(today) - d.getTime()) / 864e5 > RECHECK_DAYS) stale.push(`${r.name} ${id} (${f.read})`);
  }
  ok(bad.length === 0, `${r.name}: all ${facts.length} facts have their own page and the day read`, bad.join("; "));
  ok(r.ahead.length > 0 && r.behind.length > 0, `${r.name}: says where it is ahead and where TypePlay is`, `${r.ahead.length} / ${r.behind.length}`);
  ok(/^[a-z0-9-]+$/.test(r.slug), `${r.name}: address /alternatives/${r.slug}`, r.slug);
  // Its questions: 3 to 5, each answered by TypePlay, and every fact of its answer one of its sourced facts above (the
  // same object, so the same page and day), never words of their own.
  const qs = questions(r);
  const sourced = new Set(facts.map(([, f]) => f));
  const strays = qs.flatMap((q) => q.them.filter((f) => !sourced.has(f) && !(f.on && Object.values(r.facts).some((x) => x.text === f.text && x.url === f.url && x.read === f.read))).map((f) => `${q.id}: ${f.text.slice(0, 40)}`));
  ok(qs.length >= 3 && qs.length <= 5 && qs.every((q) => q.us.length > 0), `${r.name}: ${qs.length} questions, each answered for TypePlay too`, String(qs.length));
  ok(strays.length === 0, `${r.name}: every answer's fact is a sourced fact of ${r.name}'s`, strays.join("; "));
}
ok(new Set(rivals.map((r) => r.slug)).size === rivals.length, `${rivals.length} rivals, each its own address`, rivals.map((r) => r.slug).join(", "));
ok(topics.every((t) => ours[t.id]?.text), "TypePlay's column has every topic", topics.filter((t) => !ours[t.id]?.text).map((t) => t.id).join(", "));

// ---- 3. What the pages and llms.txt say: every number is site.ts's or the fact's own -------------------------------
// The numbers site.ts has, written as the pages write them ("1,300", "$20", "0.4").
const fmt = (n) => n.toLocaleString("en-US");
const ourNumbers = new Set(
  [
    ...plans.flatMap((p) => [p.price, p.credits]),
    credits.freePerMonth,
    credits.freePerDay,
    credits.freeFirstDay,
    credits.pack.price,
    credits.pack.credits,
    credits.pack.months,
    ...Object.values(credits.typical),
    site.refundDays,
  ].map(fmt),
);
const numbersIn = (text) => (text.replace(/\b[23]D\b/g, "").match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,$/, ""));
const sample = [{ id: "abcd1234", name: "Sky Hopper", genre: "arcade" }];
const llms = llmsText(sample, true);
const ourTexts = [
  ...topics.map((t) => [`TypePlay ${t.name}`, ours[t.id].text]),
  ...rivals.flatMap((r) => [
    [`${r.name} lead`, r.lead],
    [`${r.name} description`, r.description],
    [`${r.name} kind`, r.kind],
    [`${r.name} pick`, `${r.pickThem} ${r.pickUs}`],
    ...r.behind.map((b, i) => [`${r.name} TypePlay ahead ${i + 1}`, b]),
    // Its questions and TypePlay's answers (a rival's part is its sourced facts, checked above).
    ...questions(r).flatMap((q) => [[`${r.name} question ${q.id}`, q.q], ...q.us.map((o, i) => [`${r.name} answer ${q.id} ${i + 1}`, o.text])]),
    [`${r.name} moving`, `${moving.title(r.name)} ${moving.lead(r.name)}`],
  ]),
  ...moving.steps.map((t, i) => [`moving step ${i + 1}`, t]),
  ["hub description", alternativesDescription],
  // llms.txt without its gallery lines (players' game names are theirs, not prices).
  ["llms.txt", llms.split("\n").filter((l) => !l.includes("/play/")).join("\n")],
];
const foreign = ourTexts.flatMap(([where, text]) => numbersIn(text).filter((n) => !ourNumbers.has(n)).map((n) => `${where}: ${n}`));
ok(foreign.length === 0, "every number TypePlay's words show is site.ts's (prices, credits, limits)", foreign.join("; "));
const rivalForeign = rivals.flatMap((r) => [...Object.values(r.facts), ...r.ahead].filter((f) => hasNumber(f.text) && !f.url).map((f) => `${r.name}: ${f.text.slice(0, 40)}`));
ok(rivalForeign.length === 0, "every rival number is in a fact with its page", rivalForeign.join("; "));

// ---- 4. Our plans as the API sells them -----------------------------------------------------------------------------
const apiId = (id) => (id === "ultra-plus" ? "ultraplus" : id);
ok(JSON.stringify(plans.map((p) => apiId(p.id))) === JSON.stringify(PLANS), "site.ts has the API's plans, in its order", plans.map((p) => p.id).join(", "));
for (const p of plans) {
  const price = PLAN_PRICE_CENTS[apiId(p.id)] / 100;
  const said = `${p.name} $${fmt(price)} (${fmt(PLAN_CREDITS[apiId(p.id)])} credits`;
  ok(llms.includes(said), `llms.txt: "${said}…" as the API sells it`, "not found");
}
const medium = plans.find((p) => p.id === "medium");
const top = plans.at(-1);
const paidSaid = `${medium.name} $${fmt(PLAN_PRICE_CENTS.medium / 100)} a month (${fmt(PLAN_CREDITS.medium)} credits) up to ${top.name} $${fmt(PLAN_PRICE_CENTS[apiId(top.id)] / 100)} (${fmt(PLAN_CREDITS[apiId(top.id)])})`;
ok(ours.paid.text.startsWith(paidSaid), `the comparison table's paid plans: "${paidSaid}"`, ours.paid.text);
ok(llms.startsWith(`# ${site.name}\n\n> `), "llms.txt opens with the H1 and the summary blockquote (llmstxt.org)", llms.slice(0, 40));
ok(rivals.every((r) => llms.includes(`/alternatives/${r.slug})`)), "llms.txt links every comparison", "");

// ---- 5. What search shows --------------------------------------------------------------------------------------------
for (const r of rivals) {
  ok(rivalTitle(r).length <= TITLE_MAX, `${r.name}: title "${rivalTitle(r)}" fits ${TITLE_MAX}`, `${rivalTitle(r).length}`);
  ok(r.description.length <= DESCRIPTION_MAX, `${r.name}: description fits ${DESCRIPTION_MAX}`, `${r.description.length}`);
}
ok(`${alternativesTitle} | ${site.name}`.length <= TITLE_MAX, `the hub's title fits ${TITLE_MAX}`, alternativesTitle);
ok(alternativesDescription.length <= DESCRIPTION_MAX, `the hub's description fits ${DESCRIPTION_MAX}`, `${alternativesDescription.length}`);

if (stale.length) console.log(`\nRecheck on their pages (read more than ${RECHECK_DAYS} days ago): ${stale.join(", ")}`);
if (failures) {
  console.log(`\n${failures} failed. Numbers come from content/site.ts (ours) or a sourced fact in content/compare.ts (a rival's).`);
  process.exit(1);
}
console.log("\nThe comparison pages' and llms.txt's numbers come from site.ts and sourced, dated facts.");
