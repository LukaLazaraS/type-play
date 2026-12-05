// The owner's icon control (2026-12-05: the Share menu's Icon part, components/app/IconPart.tsx) and its chat line, on a
// stack of its own (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free, the fake agent).
// A maker builds a game (the fake agent makes its icon), then, at 1440x900: Upload refuses a GIF, a picture over 8 MB and
// one under 256 px in the browser (no request sent), takes a JPEG with EXIF (the icon served is a 1024 PNG with no
// metadata), Remove goes back to the build's icon, New icon (its cost said first) runs the icon-only change through the
// chat (a new version with a new icon, charged), the chat line "use this picture as the icon" with a picture attached
// sets it (no message, no credits), and "make a new icon" typed in the chat is an icon-only change too. Then the control
// at 390x844 (touch), 1440x900 and 390x844 at 200% text, measured for words cut or running out.
// Build the API first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-icon.mjs [outDir]
// Shots in .impeccable/review/icon/.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { brokenWords, doubleText, pageShot, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const sharp = createRequire(join(root, "package.json"))("sharp");
const out = process.argv[2] ?? join(root, ".impeccable/review/icon");
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};

// Test pictures: a JPEG with EXIF (camera and GPS-like tags), a 64 px PNG, and 8 MB + 1 byte called a PNG.
const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 40, g: 160, b: 220 } } })
  .composite([{ input: Buffer.from('<svg width="300" height="300"><circle cx="150" cy="150" r="140" fill="#ff5a36"/></svg>'), left: 520, top: 150 }])
  .jpeg()
  .withExif({ IFD0: { Make: "TestCam", Model: "Secret-1", Copyright: "private" } })
  .toBuffer();
const tiny = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#33aa55" } }).png().toBuffer();
const huge = Buffer.alloc(8 * 1024 * 1024 + 1, 1);
const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary");

const stack = await startStack("icon", await useOwnStack("icon", 3));
const { base, apiBase } = stack;
const stamp = Date.now().toString(36);
const email = `icon-${stamp}@dev.test`;
const api = (method, path, body) =>
  fetch(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({
    status: r.status,
    body: await r.json().catch(() => null),
  }));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const iconSrc = (p) => p.locator(".share__icon .icontile img").getAttribute("src").catch(() => null);
const openShare = async (p) => {
  if (!(await p.locator(".share__icon").isVisible().catch(() => false))) await p.getByRole("button", { name: /Share this game|Shared: change sharing/ }).first().click();
  await p.locator(".share__icon").waitFor({ timeout: 15_000 });
};
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("page error:", e.message));
  let puts = 0;
  p.on("request", (r) => r.method() === "PUT" && /\/icon$/.test(r.url()) && puts++);
  await p.goto(`${base}/create?prompt=${encodeURIComponent("Make an endless runner where a robot jumps over crates")}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await p.locator("#dev-email").waitFor({ timeout: 60_000 });
  await p.fill("#dev-email", email);
  await p.getByRole("button", { name: "Dev sign-in" }).click();
  await p.getByRole("button", { name: "Build my game" }).click();
  await p.waitForURL(/\/games\/[a-z0-9]+$/, { timeout: 60_000 });
  const id = p.url().split("/").pop();
  await p.locator(".msg__meta", { hasText: "version 1" }).waitFor({ timeout: 120_000 });
  await api("PATCH", `/projects/${id}`, { name: "Robot Crate Run" });
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.getByRole("button", { name: "Share this game" }).first().waitFor({ timeout: 60_000 });

  // ---- The control: the build's icon, what New icon costs, no Remove ----
  await openShare(p);
  const built = await iconSrc(p);
  check("the control shows the build's icon", /\/builds\/[a-z0-9]+-v1\/icon\.png$/.test(built ?? ""), built);
  const cost = await p.locator(`#share-icon-${id}-cost`).innerText();
  check("New icon's cost is said before it is pressed", /New icon: about [\d.]+ credits?/.test(cost), cost);
  check("no Remove while the icon is the AI's", (await p.locator(".share__icon").getByRole("button", { name: "Remove" }).count()) === 0);
  await pageShot(p, { path: join(out, "1440x900-1-control.png") });

  // ---- Upload: refused in the browser first ----
  const file = p.locator(".share__icon input[type=file]");
  for (const [what, f, words] of [
    ["a GIF", { name: "a.gif", mimeType: "image/gif", buffer: gif }, /isn't a PNG, JPEG or WebP/],
    ["over 8 MB", { name: "big.png", mimeType: "image/png", buffer: huge }, /over 8 MB/],
    ["under 256 px", { name: "tiny.png", mimeType: "image/png", buffer: tiny }, /too small: at least 256/],
  ]) {
    await file.setInputFiles(f);
    const line = await p.locator(".share__icon .error-line").innerText({ timeout: 5000 }).catch(() => "");
    check(`Upload refuses ${what} at once, in a plain sentence`, words.test(line) && puts === 0, `${line} (requests ${puts})`);
  }

  // ---- Upload: a JPEG with EXIF becomes a clean 1024 PNG ----
  await file.setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await p.locator(".share__icon").getByRole("button", { name: "Remove" }).waitFor({ timeout: 20_000 });
  const own = await iconSrc(p);
  check("an upload becomes the game's icon", new RegExp(`/builds/icons/${id}-[0-9a-f]{12}\\.png$`).test(own ?? ""), own);
  const served = Buffer.from(await (await fetch(own)).arrayBuffer());
  const meta = await sharp(served).metadata();
  check("the icon served is a 1024x1024 PNG with its metadata dropped", meta.format === "png" && meta.width === 1024 && meta.height === 1024 && !meta.exif && !meta.icc && !meta.xmp, `${meta.format} ${meta.width}x${meta.height} exif ${!!meta.exif}`);
  check("the note says it is the owner's", /Yours/.test(await p.locator(`#share-icon-${id}-note`).innerText()));
  await pageShot(p, { path: join(out, "1440x900-2-uploaded.png") });

  // ---- Remove: back to the build's ----
  await p.locator(".share__icon").getByRole("button", { name: "Remove" }).click();
  await p.locator(".share__icon").getByRole("button", { name: "Remove" }).waitFor({ state: "detached", timeout: 15_000 });
  await p.waitForFunction((was) => document.querySelector(".share__icon .icontile img")?.getAttribute("src") !== was, own, { timeout: 10_000 }).catch(() => {});
  const back = await iconSrc(p);
  if (back !== built) console.log("api says:", JSON.stringify((await api("GET", `/projects/${id}`)).body?.icon), "note:", await p.locator(`#share-icon-${id}-note`).innerText());
  check("Remove goes back to the build's icon", back === built, back);
  const ownGone = await fetch(own).then((r) => r.status);
  check("the uploaded file is taken down", ownGone === 404, String(ownGone));

  // ---- New icon: the icon-only change through the chat (the fake agent), charged ----
  const before = (await api("GET", "/me")).body?.credits?.available;
  await p.locator(".share__icon").getByRole("button", { name: "New icon" }).click();
  await p.locator(".msg", { hasText: "Make a new icon for this game." }).first().waitFor({ timeout: 15_000 });
  check("New icon sends its message to the chat", true);
  await p.locator(".msg__meta", { hasText: "version 2" }).waitFor({ timeout: 120_000 });
  await openShare(p);
  await p.waitForFunction(() => /-v2\/icon\.png$/.test(document.querySelector(".share__icon .icontile img")?.getAttribute("src") ?? ""), null, { timeout: 20_000 }).catch(() => {});
  const remade = await iconSrc(p);
  check("New icon: version 2 with a new icon", /-v2\/icon\.png$/.test(remade ?? ""), remade);
  const after = (await api("GET", "/me")).body?.credits?.available;
  check("New icon is charged like a change (credits went down)", typeof before === "number" && typeof after === "number" && after < before, `${before} -> ${after}`);
  const v1 = Buffer.from(await (await fetch(built)).arrayBuffer());
  const v2 = Buffer.from(await (await fetch(remade)).arrayBuffer());
  check("the new icon is a different picture", !v1.equals(v2));

  // ---- The chat line with a picture attached: the owner's icon, no message ----
  await p.keyboard.press("Escape");
  const msgs = await p.locator(".msg").count();
  await p.locator(".composer input[type=file]").setInputFiles({ name: "cat.jpg", mimeType: "image/jpeg", buffer: photo });
  await p.locator(".composer .thumb").first().waitFor({ timeout: 15_000 });
  await p.fill("#say", "use this picture as the icon");
  await p.keyboard.press("Enter");
  const said = await p.locator("#say-tip", { hasText: "that picture is the game's icon now" }).innerText({ timeout: 20_000 }).catch(() => "");
  check("\"use this picture as the icon\" with a picture: done, said in the chat's tip line", !!said, said);
  await openShare(p);
  const chatOwn = await iconSrc(p);
  check("... and it is the owner's icon now", new RegExp(`/builds/icons/${id}-`).test(chatOwn ?? ""), chatOwn);
  check("... with no message sent and the picture out of the box", (await p.locator(".msg").count()) === msgs && (await p.locator(".composer .thumb").count()) === 0);
  await p.keyboard.press("Escape");

  // ---- "make a new icon" typed: an icon-only change (the owner's upload stays the icon shown) ----
  await p.fill("#say", "make a new icon");
  await p.keyboard.press("Enter");
  await p.locator(".msg__meta", { hasText: "version 3" }).waitFor({ timeout: 120_000 });
  const proj = (await api("GET", `/projects/${id}`)).body;
  check("\"make a new icon\" in the chat: version 3, the owner's icon still shown", proj?.currentVersion === 3 && proj?.ownIcon === true, `v${proj?.currentVersion} own ${proj?.ownIcon}`);
  await api("DELETE", `/projects/${id}/icon`);
  const v3 = (await api("GET", `/projects/${id}`)).body?.icon;
  check("... and back to the build's: version 3's own icon", /-v3\/icon\.png$/.test(v3 ?? ""), v3);
  const signedIn = await ctx.storageState();
  await ctx.close();

  // ---- The control at three shapes ----
  for (const shape of [
    { name: "390x844", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { name: "1440x900", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
    { name: "390x844-200", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, large: true },
  ]) {
    const { large, name, ...options } = shape;
    const c = await browser.newContext({ ...options, storageState: signedIn });
    const q = await c.newPage();
    await q.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await q.locator(".ws").waitFor({ timeout: 60_000 });
    if (options.isMobile) await q.getByRole("tab", { name: /^Play/ }).click({ timeout: 60_000 });
    await openShare(q);
    if (large) await doubleText(q);
    await q.locator(".share__icon").scrollIntoViewIfNeeded();
    await q.waitForTimeout(400);
    await pageShot(q, { path: join(out, `${name}-control.png`) });
    const wide = await wideParts(q);
    const broken = await brokenWords(q);
    check(`${name}: the control fits (nothing runs out, no word cut)`, wide.width <= wide.screen && !broken.length, JSON.stringify({ wide, broken }).slice(0, 300));
    await c.close();
  }
} catch (e) {
  check(`the walk-through ran through (${e.message.split("\n")[0]})`, false);
  console.log(e.stack?.split("\n").slice(0, 3).join("\n"));
  console.log(String(stack.apiLog()).slice(-1500));
} finally {
  await browser.close();
  const closed = await fetch(`${apiBase}/me`, { method: "DELETE", headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) })
    .then((r) => r.status)
    .catch(() => 0);
  check("cleanup: the test account closed", closed === 200 || closed === 401, String(closed));
  stack.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
