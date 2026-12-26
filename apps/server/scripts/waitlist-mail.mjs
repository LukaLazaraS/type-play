// The open launch's waitlist mail (docs/beta/launch-waitlist-mail.md): one email to each person who asked "Tell me when
// it opens" on the closed-beta page, sent as beta 2's were (docs/beta/beta2-2026-11-19.md): from Luka's Gmail in this PC's
// automation Edge, one by one, each checked before Send. The privacy policy keeps an address "until we've told you", so
// an address leaves the waitlist (live database) right after its mail is confirmed sent, and only then.
//
//   node apps/server/scripts/waitlist-mail.mjs plan [--from <file>]   read the live waitlist (`admin:live waitlist list`),
//                                    write each person's mail to data/waitlist-mail/plan.json (git-ignored: addresses
//                                    are personal data); --from reads a saved list instead (a test)
//   node apps/server/scripts/waitlist-mail.mjs next                 the next mail to send: To, Subject, the body, and a
//                                    Gmail compose link that opens it filled in
//   node apps/server/scripts/waitlist-mail.mjs sent <email> [--dry-run]   after Gmail said "Message sent": takes the
//                                    address off the live waitlist (`admin:live waitlist remove`, an audit row with it
//                                    scrambled) and marks the mail sent; --dry-run prints the command and changes nothing
//   node apps/server/scripts/waitlist-mail.mjs status               sent / left, addresses half hidden
//
// Nothing here sends mail: the sending session opens each compose link, checks it, presses Send, sees "Message sent",
// then runs `sent`. A Gmail send that fails leaves the address on the list.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const dir = join(root, "data", "waitlist-mail");
const planFile = join(dir, "plan.json");
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? (rest[i + 1] ?? "") : null;
};

export const SUBJECT = "TypePlay is open: make your first game";

/** "2026-11-04" -> "4 November". */
export function dayOf(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })}`;
}

/** The mail, plain text (Gmail's compose window keeps the line breaks). */
export function bodyOf(email, asked) {
  return [
    "Hi there,",
    "",
    `On ${dayOf(asked)} you asked to hear when TypePlay opens. It's open now, for everyone.`,
    "",
    "TypePlay makes a game from one sentence. You type the game you want, an AI builds it, and you play it in your browser. Then you change it by writing what you want: \"make the fox faster\", \"add coins\", \"make it night\".",
    "",
    "Start here: https://typeplay.app/create",
    `Sign in with the same Google account (${email}).`,
    "",
    "Good to know:",
    "- Free is 20 credits a month, no card, up to 5 a day (10 on your first day). A new game uses about 4 to 5 credits, so about 4 new games a month.",
    "- A new game takes 10 to 25 minutes. You can close the tab: it keeps building, and it waits for you under My games, at the top right.",
    "- Simple ideas work best on the free plan, for example \"An endless runner where a fox jumps over logs at night\".",
    "- It plays on your phone too, and Share gives you a link to send a friend.",
    "",
    "When you've played it, reply and tell me what you liked, what confused you, or what broke. I read every reply.",
    "",
    "Luka",
    "TypePlay",
    "",
    "You're getting this because you asked on typeplay.app to be told when TypePlay opens. This is the only mail about it: your address is now off that list.",
  ].join("\n");
}

const composeUrl = (to, subject, body) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const hide = (email) => email.replace(/^(.)[^@]*/, "$1•••");

/** `admin waitlist list` lines: "<email padded> asked YYYY-MM-DD". */
export function parseList(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+@\S+)\s+asked (\d{4}-\d{2}-\d{2})\s*$/.exec(line.trim());
    if (m) out.push({ email: m[1], asked: m[2] });
  }
  return out;
}

function admin(args) {
  // The live database's admin CLI (src/admin-live.ts): only the root .env's live values.
  return spawnSync("npm", ["run", "--silent", "admin:live", "-w", "@typeplay/server", "--", ...args], { windowsHide: true, cwd: root, encoding: "utf8", shell: process.platform === "win32" });
}

const readPlan = () => {
  if (!existsSync(planFile)) throw new Error(`no plan yet: run "plan" first (${planFile})`);
  return JSON.parse(readFileSync(planFile, "utf8"));
};
const writePlan = (plan) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
};

function main() {
  if (cmd === "plan") {
    const from = flag("--from");
    let text;
    if (from) text = readFileSync(from, "utf8");
    else {
      const r = admin(["waitlist", "list"]);
      if (r.status !== 0) throw new Error(`admin:live waitlist list failed (exit ${r.status}): ${(r.stderr || r.stdout).slice(-400)}`);
      text = r.stdout;
    }
    const people = parseList(text);
    // Oldest first, as the list comes; Outlook and Hotmail last (beta 2's design review: their filters are the strictest).
    const late = (e) => /@(outlook|hotmail|live|msn)\./i.test(e);
    people.sort((a, b) => Number(late(a.email)) - Number(late(b.email)));
    const plan = {
      madeAt: new Date().toISOString(),
      mails: people.map((p) => {
        const body = bodyOf(p.email, p.asked);
        return { ...p, subject: SUBJECT, body, compose: composeUrl(p.email, SUBJECT, body), sentAt: null };
      }),
    };
    writePlan(plan);
    console.log(`${plan.mails.length} mail${plan.mails.length === 1 ? "" : "s"} planned: ${plan.mails.map((m) => hide(m.email)).join(", ") || "(the waitlist is empty)"}`);
    console.log(`written to ${planFile}`);
    return;
  }
  if (cmd === "next") {
    const m = readPlan().mails.find((x) => !x.sentAt);
    if (!m) return console.log("every mail is sent");
    console.log(`To: ${m.email}\nSubject: ${m.subject}\n\n${m.body}\n\nGmail compose link (opens it filled in):\n${m.compose}`);
    return;
  }
  if (cmd === "sent") {
    const email = rest.find((a) => !a.startsWith("--"));
    if (!email) throw new Error("usage: sent <email> [--dry-run]");
    const plan = readPlan();
    const m = plan.mails.find((x) => x.email.toLowerCase() === email.toLowerCase());
    if (!m) throw new Error(`${email} is not in the plan`);
    if (m.sentAt) return console.log(`${hide(m.email)}: already marked sent at ${m.sentAt}`);
    if (rest.includes("--dry-run")) return console.log(`dry run: would run admin:live waitlist remove ${m.email}, then mark it sent`);
    const r = admin(["waitlist", "remove", m.email]);
    // Already off the list (taken off by mail meanwhile) still counts as done: the mail went out.
    if (r.status !== 0 && !/is not on the waitlist/.test(r.stderr + r.stdout)) throw new Error(`waitlist remove failed (exit ${r.status}): ${(r.stderr || r.stdout).slice(-400)}`);
    m.sentAt = new Date().toISOString();
    writePlan(plan);
    const left = plan.mails.filter((x) => !x.sentAt).length;
    console.log(`${hide(m.email)}: sent, off the waitlist; ${left} left`);
    return;
  }
  if (cmd === "status") {
    const plan = readPlan();
    const sent = plan.mails.filter((x) => x.sentAt);
    console.log(`${sent.length} sent, ${plan.mails.length - sent.length} left (plan of ${plan.madeAt})`);
    for (const m of plan.mails) console.log(`  ${hide(m.email).padEnd(30)} asked ${m.asked}  ${m.sentAt ? `sent ${m.sentAt.slice(0, 16)}Z` : "-"}`);
    return;
  }
  console.log("usage: waitlist-mail.mjs plan [--from <file>] | next | sent <email> [--dry-run] | status");
  process.exitCode = 2;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/").replace(/^\//, "")}`) {
  try {
    main();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
