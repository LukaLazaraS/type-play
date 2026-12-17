// The env the screenshot scripts share with the API they drive (docs/environments.md): this PC's development database
// (typeplay_dev, from .env.development), never the live one. Needs the API built (npm run build -w @typeplay/server).
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freePorts, lock, runDatabase } from "../../../scripts/test-run.mjs";

const root = join(import.meta.dirname, "../../..");

export async function useDevEnv() {
  const { assertLocalDatabase, loadEnvFiles } = await import("../../server/dist/env-files.js");
  loadEnvFiles(root, "development");
  assertLocalDatabase(process.env.DATABASE_URL, "development");
}

/**
 * For a walk-through that starts a stack of its own (shot-beta, shot-compare, shot-kinds, shot-platform, shot-queue), so
 * any number of them, from any checkout, run at once beside the local site and the tests (scripts/test-run.mjs): the env above,
 * then a database of the run's own (typeplay_autotest_shot_<name>_<id>, dropped at the end) that the API it starts and
 * the admin CLI use instead of typeplay_dev, and `count` ports picked free. First it waits for this checkout's `next dev`
 * to be its own: two walk-throughs in one checkout would share tsconfig.json (`next dev` writes its type folders into
 * it, and each puts it back as it found it) and, the same one twice, its .next folder. Other checkouts never wait.
 */
export async function useOwnStack(name, count) {
  await useDevEnv();
  await ownNextDev();
  const { url } = await runDatabase(`shot_${name}`);
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;
  return freePorts(count);
}

/** This checkout's `next dev` for this walk-through alone, until it exits (see above); held, it returns at once. */
export const ownNextDev = () => lock(`next dev in ${join(root, "apps/web")}`);

/** 200% text (a phone's large-text setting), as shot-launch emulates it: every font size and line height doubled. Not
 * the stand-in for Google's sign-in button (gis-stub.mjs): Google's real one is its own page in a frame of the size we
 * ask for, which draws its words itself, so its doubled words in a 40px pill would be a fault of the stand-in only.
 * Then the viewport one pixel wider and back: Edge keeps a container query in em (the large-text layouts: IconChoice,
 * the credits table) as it was until a container's size changes, not its font size, and a phone's setting is there
 * before the page is first laid out (2026-11-21). */
export const doubleText = async (page) => {
  await page.evaluate(() => {
    const els = [...document.querySelectorAll("body *")].filter((el) => !el.closest(".stub-gis"));
    const sizes = els.map((el) => [parseFloat(getComputedStyle(el).fontSize), getComputedStyle(el).lineHeight]);
    els.forEach((el, i) => {
      el.style.fontSize = `${sizes[i][0] * 2}px`;
      if (sizes[i][1].endsWith("px")) el.style.lineHeight = `${parseFloat(sizes[i][1]) * 2}px`;
    });
  });
  const vp = page.viewportSize();
  if (vp) {
    await page.setViewportSize({ width: vp.width + 1, height: vp.height });
    await page.setViewportSize(vp);
  }
};

/** A picture of the page as the screen shows it (Playwright's screenshot options; `fullPage` for the whole page).
 * Chromium's full-page picture drops a touch screen's emulation while it draws, so a phone's finger-sized rules
 * (`pointer: coarse`) were missing from every full phone picture while the page itself had them (2026-11-21: /create's
 * Effort row wrapped on the phone, one line in its picture). On a touch screen the viewport is made as tall as the page
 * for the picture instead, and set back; a page wider than the screen keeps the full-page picture, which shows how far
 * it runs out. Past 16000px the browser can't draw one picture: shot-compare.mjs cuts those in pieces. */
export async function pageShot(page, { fullPage, ...options }) {
  if (!fullPage) return page.screenshot(options);
  const tall = await page.evaluate(() => matchMedia("(pointer: coarse)").matches && document.documentElement.scrollWidth <= window.innerWidth);
  if (!tall) return page.screenshot({ ...options, fullPage: true });
  const screen = page.viewportSize();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  try {
    await page.setViewportSize({ width: screen.width, height: Math.min(height, 16000) });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    return await page.screenshot(options);
  } finally {
    await page.setViewportSize(screen);
  }
}
/** Where the page grows wider than the screen: its width, and the outermost pieces that stick out (not inside a box that
 * clips; screen-reader-only words and Next's dev overlay don't count), then words that run out of a box that stays inside.
 * `{ width, screen, parts }`. */
export const wideParts = (page) =>
  page.evaluate(() => {
    const vw = window.innerWidth;
    const desc = (el) => `${el.tagName.toLowerCase()}${el.classList.length ? "." + [...el.classList].join(".") : ""}`;
    const right = (el) => el.getBoundingClientRect().right;
    const clipped = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return true;
      return false;
    };
    const out = [...document.querySelectorAll("body *")].filter((el) => el.getClientRects().length && !el.closest(".sr-only, nextjs-portal") && right(el) > vw + 1 && !clipped(el));
    // The outermost pieces past the edge; when the page itself grew (a grid or flex box made as wide as what is in it, so
    // every box up to <body> is past the edge), the innermost ones instead: what made it grow.
    let picked = out.filter((el) => !(el.parentElement && out.includes(el.parentElement)));
    if (!picked.length || picked.every((el) => el.parentElement === document.body)) picked = out.filter((el) => ![...el.children].some((c) => out.includes(c)));
    const parts = picked.slice(0, 6).map((el) => `${desc(el)} to ${Math.round(right(el))}px`);
    // Words that run past the edge out of a box that doesn't (an unbreakable address in a paragraph): their text, too.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && parts.length < 10; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || el.closest("svg, .wallpaper, .sr-only, nextjs-portal, script, style") || clipped(el) || right(el) > vw + 1) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width && r.right > vw + 1) parts.push(`"${n.textContent.trim().slice(0, 40)}" in ${desc(el)} to ${Math.round(r.right)}px`);
    }
    // Still nothing while the page is wider: the innermost boxes past the edge, inside a clipping box or not (an
    // absolutely placed box is clipped only by a box it is placed in), drawings and screen-reader-only words too.
    if (!parts.length && document.documentElement.scrollWidth > vw) {
      const all = [...document.querySelectorAll("body *")].filter((el) => el.getClientRects().length && !el.closest(".wallpaper, nextjs-portal") && right(el) > vw + 1);
      for (const el of all.filter((el) => ![...el.children].some((c) => all.includes(c))).slice(0, 6)) parts.push(`${desc(el)} to ${Math.round(right(el))}px (in a clipping box)`);
    }
    return { width: document.documentElement.scrollWidth, screen: vw, parts };
  });

/** What is cut off or spills out of its card inside `scope` (a wizard's walk-through), as lines naming each piece:
 *  - a box that hides or clips its overflow and holds more than it shows, sideways or downwards (a line-clamped
 *    paragraph, a label cut at the box's edge);
 *  - a piece whose right edge passes its card's inside (the card's box less its padding) while still on the screen (a
 *    button wider than its column at 200% text: past the screen is wideParts' fault). The outermost such piece only.
 * `skip`: a selector for pieces that scroll or clip on purpose (a field's value, a log, a picture's crop). */
export const cutParts = (page, scope, skip) =>
  page.evaluate(
    ({ scope, skip }) => {
      const vw = window.innerWidth;
      const desc = (el) => `${el.tagName.toLowerCase()}${el.classList.length ? "." + [...el.classList].join(".") : ""}`;
      const all = [...document.querySelectorAll(`${scope} *`)].filter((el) => el.getClientRects().length && !el.closest(`.sr-only, ${skip}`));
      const parts = [];
      for (const el of all) {
        const cs = getComputedStyle(el);
        const hides = (v) => v === "hidden" || v === "clip";
        if (hides(cs.overflowX) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) parts.push(`${desc(el)} ${el.scrollWidth}>${el.clientWidth} wide`);
        else if (hides(cs.overflowY) && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1) parts.push(`${desc(el)} ${el.scrollHeight}>${el.clientHeight} high`);
      }
      // The card's inside, and whether a box between the piece and its card clips it (then that box is what to measure).
      const inside = (card) => {
        const r = card.getBoundingClientRect();
        return r.right - (parseFloat(getComputedStyle(card).paddingRight) || 0) - (parseFloat(getComputedStyle(card).borderRightWidth) || 0);
      };
      const spill = new Set();
      for (const el of all) {
        const card = el.parentElement?.closest(".widget");
        if (!card) continue;
        let clipped = false;
        for (let p = el.parentElement; p && p !== card; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") clipped = true;
        if (clipped) continue;
        const right = el.getBoundingClientRect().right;
        if (right > inside(card) + 1 && right <= vw + 1) spill.add(el);
      }
      for (const el of spill) {
        if (el.parentElement && spill.has(el.parentElement)) continue;
        const card = el.parentElement.closest(".widget");
        parts.push(`${desc(el)} "${(el.textContent ?? "").trim().slice(0, 24)}" past its card's inside to ${Math.round(el.getBoundingClientRect().right)}px (inside ends ${Math.round(inside(card))}px)`);
      }
      return parts.slice(0, 6);
    },
    { scope, skip },
  );

/** Words the layout breaks across two lines inside the word (a large-text fault: "Platforme / r"), each with where it is
 * and whether the browser may show a hyphen there (a soft hyphen in the word, or `hyphens: auto`). A hyphen, dash or
 * slash is a place to break, so "power-up" is two words, and so are an address's places (ui/Address.tsx): after "@" and
 * "_", before a dot that starts a word ("hello@" / "typeplay.app" is not a broken word; "1.2K" stays one word). A word
 * wider than the page's column it is in is named "(longer than its line)": breaking it is right, the others are faults;
 * one whose last line is punctuation alone ("Android" / ".") is named "(lone punctuation)", a fault however long it is. Visible text only; screen-reader-only words, Next's dev overlay and logs (`pre`: machine text, which by convention breaks
 * anywhere) don't count. `strict` (a selector, optional): a word inside it is also named "(strict)", for a check that
 * keeps those whole even when they are longer than their line (headings, buttons and labels: a smaller size by zoom is
 * the fix there, DESIGN.md's Large Text Rule). */
export const brokenWords = (page, strict = null) =>
  page.evaluate((strict) => {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && found.length < 12; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || el.closest(".sr-only, nextjs-portal, script, style, noscript, [hidden], pre")) continue;
      for (const m of n.textContent.matchAll(/[^\s\-\u2010\u2013\u2014/@_.]+(?:\.(?![A-Za-z])[^\s\-\u2010\u2013\u2014/@_.]*)*/g)) {
        if (m[0].replace(/\u00AD/g, "").length < 2) continue;
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        const tops = rects.map((r) => Math.round(r.top));
        if (tops.length < 2 || Math.max(...tops) - Math.min(...tops) < 4) continue;
        // Longer than any line it could have: wider, whole, than the page's column it is in (the nearest box at least 60%
        // of the screen wide: a card's inside, a widget's), as a 7-letter word in a 72px headline on a 280px phone.
        // Breaking that one is the only way; the fault is a word that would fit (a narrow column, a pill beside it).
        let box = el;
        while (box.parentElement && box !== document.body && box.getBoundingClientRect().width < 0.6 * window.innerWidth) box = box.parentElement;
        const bs = getComputedStyle(box);
        const room = box.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight);
        const whole = rects.reduce((sum, r) => sum + r.width, 0);
        const longer = whole > room - 1; // broken, so not whole on a line: its pieces' sum can round to the room itself
        const cs = getComputedStyle(el);
        const hyphen = m[0].includes("\u00AD") || cs.hyphens === "auto";
        const where = el.closest("h1, h2, h3, button, a, label, p, li, td, th, dd, dt, span, div") ?? el;
        // Its last line only punctuation ("Android" / "."): a fault even when the word is longer than its line, since a
        // soft hyphen at a syllable breaks it where it reads ("An-droid."; content/gallery.ts genreBreakable).
        let tail = "";
        for (let i = m[0].length - 1; i > 0; i--) {
          const c = document.createRange();
          c.setStart(n, m.index + i);
          c.setEnd(n, m.index + i + 1);
          const r = [...c.getClientRects()].find((x) => x.width > 0);
          if (r && Math.round(r.top) < Math.max(...tops) - 3) break;
          tail = m[0][i] + tail;
        }
        const lone = /^[.,:;!?\u2026)\]"'\u2019\u201D]+$/.test(tail.replace(/\u00AD/g, ""));
        found.push(`"${m[0].replace(/\u00AD/g, "")}" in ${where.tagName.toLowerCase()}${where.classList.length ? "." + [...where.classList].join(".") : ""}${hyphen ? " (hyphen)" : ""}${lone ? " (lone punctuation)" : longer ? " (longer than its line)" : ""}${strict && el.closest(strict) ? " (strict)" : ""}`);
      }
    }
    return found;
  }, strict);

/** Fields whose value is wider than their box (validation r1 item 2: at 280 and 320 px with 200% text the date fields
 * showed "12/13/20"). A text box by scrollWidth over clientWidth; a date box doesn't scroll (Chromium clips its parts
 * inside, scrollWidth stays the box's), so its parts are measured in its own shadow tree (CDP, pierce): the month, day and
 * year past the right edge of the box's edit area, or the calendar button past the box. */
export async function clippedFields(page, scope) {
  const ids = await page.evaluate((scope) => [...document.querySelectorAll(`${scope} input`)].filter((el) => el.id && el.getClientRects().length && !el.closest(".sr-only")).map((el) => el.id), scope);
  const found = await page.evaluate(
    (ids) =>
      ids
        .map((id) => document.getElementById(id))
        .filter((el) => !["checkbox", "radio", "file", "date", "time", "datetime-local", "month", "week"].includes(el.type) && el.scrollWidth > el.clientWidth + 1)
        .map((el) => `input#${el.id} "${el.value.slice(0, 16)}" ${el.scrollWidth}>${el.clientWidth}`),
    ids,
  );
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const attr = (n, k) => {
      const a = n.attributes ?? [];
      for (let i = 0; i < a.length; i += 2) if (a[i] === k) return a[i + 1];
      return null;
    };
    const all = (n, out = []) => {
      out.push(n);
      for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? [])]) all(c, out);
      return out;
    };
    const box = async (n) => {
      try {
        const q = (await cdp.send("DOM.getBoxModel", { backendNodeId: n.backendNodeId })).model.border;
        return { left: q[0], right: q[2] };
      } catch {
        return null; // not laid out
      }
    };
    for (const n of all(root)) {
      if (n.nodeName !== "INPUT" || !ids.includes(attr(n, "id")) || !["date", "time", "datetime-local", "month", "week"].includes(attr(n, "type"))) continue;
      const parts = all(n).filter((c) => c !== n);
      const edit = parts.find((c) => attr(c, "pseudo") === "-webkit-datetime-edit");
      const picker = parts.find((c) => attr(c, "pseudo") === "-webkit-calendar-picker-indicator");
      const fields = parts.filter((c) => /^-webkit-datetime-edit-(month|day|year|hour|minute|ampm|week)-field$/.test(attr(c, "pseudo") ?? ""));
      const [own, e, p] = [await box(n), edit && (await box(edit)), picker && (await box(picker))];
      if (!own || !e) continue;
      let right = 0;
      for (const f of fields) right = Math.max(right, (await box(f))?.right ?? 0);
      if (right > e.right + 1) found.push(`input#${attr(n, "id")} (date) its parts reach ${Math.round(right)}px, its edit area ends ${Math.round(e.right)}px`);
      else if (p && p.right > own.right + 1) found.push(`input#${attr(n, "id")} (date) its calendar button reaches ${Math.round(p.right)}px, the box ends ${Math.round(own.right)}px`);
    }
  } finally {
    await cdp.detach().catch(() => {});
  }
  return found;
}

/** A checkout without the root .env (a fresh worktree): the site's public Supabase values (content/app.ts, the URL and
 * the publishable key, nothing secret) stand in for the API this process starts. Set values are kept. */
export function fillPublicSupabase() {
  const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
  const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
  process.env.SUPABASE_URL ||= pick("supabase:url");
  process.env.SUPABASE_PUBLISHABLE_KEY ||= pick("supabase:publishableKey");
}

/**
 * The stack a walk-through of its own drives (2026-11-20, for shot-search and shot-gallery alone), on the three ports
 * useOwnStack gave: the API (DEV_AUTH=1, AGENT_FAKE=1: fake builds) on the run's database, the games origin, and the site
 * as `next dev` (an app build with dev sign-in, the closed beta and billing off) in `.next/<name>`. Needs the API built
 * and, for the games to play, the engine and a demo build in apps/games (git-ignored: a checkout without them copies
 * apps/games/engine and builds/robot-runner from the main one). The site's public Supabase values (content/app.ts) stand
 * in when the root .env isn't there, as in a fresh worktree. `stopApi()` ends the API alone (a check with the API down),
 * `startApi()` brings it back;
 * `stop()` ends everything and puts tsconfig.json back (`next dev` writes its type folders into it).
 * `realAgent: true` (opt-in, 2026-12-17, for demo-clip.mjs): the API runs the real game agent on this PC (AGENT_FAKE off;
 * the dev default AGENT_AUTH=max, Luka's login: real builds that use tokens) instead of the fake one.
 */
export async function startStack(name, [sitePort, apiPort, gamesPort], { api = {}, site = {}, realAgent = false } = {}) {
  const webDir = join(root, "apps/web");
  fillPublicSupabase();
  const tsconfig = join(webDir, "tsconfig.json");
  const tsconfigBefore = readFileSync(tsconfig, "utf8");
  const children = [];
  const start = (label, args, cwd, env) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let log = "";
    child.stdout.on("data", (d) => (log = (log + d).slice(-4000)));
    child.stderr.on("data", (d) => (log = (log + d).slice(-4000)));
    children.push(child);
    return { child, log: () => log };
  };
  const kill = (child) => {
    if (child.exitCode !== null) return;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else child.kill("SIGKILL");
  };
  const until = async (what, test, seconds, log) => {
    for (let i = 0; i < seconds * 2; i++) {
      if (await test().catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`${what} did not start: ${log?.() ?? ""}`);
  };
  const base = `http://localhost:${sitePort}`;
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const gamesBase = `http://127.0.0.1:${gamesPort}`;
  const stop = () => {
    for (const child of children.reverse()) kill(child);
    writeFileSync(tsconfig, tsconfigBefore);
  };
  try {
    let apiProc = null;
    const startApi = async () => {
      apiProc = start("api", ["dist/main.js"], join(root, "apps/server"), { PORT: String(apiPort), DEV_AUTH: "1", AGENT_FAKE: realAgent ? "" : "1", ADMIN_EMAILS: "", CORS_ORIGINS: base, BILLING_JOBS: "0", ...api });
      await until("the API", async () => (await (await fetch(`${apiBase}/health`)).json()).agent === (realAgent ? api.AGENT_AUTH || "max" : "fake"), 60, apiProc.log);
    };
    await startApi();
    const gamesProc = start("games", [join(root, "apps/games/scripts/serve.mjs"), String(gamesPort)], root, {});
    await until("the games origin", async () => (await fetch(`${gamesBase}/play.html`)).ok, 30, gamesProc.log);
    const siteProc = start("site", [join(root, "node_modules/next/dist/bin/next"), "dev", "-p", String(sitePort)], webDir, {
      NEXT_DIST_DIR: `.next/${name}`,
      NEXT_PUBLIC_APP: "1",
      NEXT_PUBLIC_DEV_AUTH: "1",
      NEXT_PUBLIC_CLOSED_BETA: "",
      NEXT_PUBLIC_API_ORIGIN: apiBase,
      NEXT_PUBLIC_GAMES_ORIGIN: gamesBase,
      NEXT_PUBLIC_PADDLE_ENV: "",
      NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "",
      ...site,
    });
    await until("the site", async () => (await fetch(`${base}/pricing`)).ok, 240, siteProc.log);
    console.log(`stack up: site :${sitePort}, API :${apiPort}, games :${gamesPort}`);
    // apiLog: the API's last output, for a check that finds it gone (its exit code is in apiExit); startApi: back after
    // stopApi, on the same port.
    return { base, apiBase, gamesBase, stopApi: () => kill(apiProc.child), startApi, apiLog: () => apiProc.log(), apiExit: () => apiProc.child.exitCode ?? apiProc.child.signalCode, siteLog: siteProc.log, stop };
  } catch (e) {
    stop();
    throw e;
  }
}
