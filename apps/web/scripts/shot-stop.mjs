// What a Stop costs and the Free plan's first day (2026-12-26), as the user reads them: pictures and checks at 390x844 and
// 1440x900 on a stack of its own (dev-env.mjs startStack). The API meters its fake builds as the live server does
// (AGENT_AUTH=api, FAKE_METER=1) through a mock Anthropic here, so a Stop costs real credits of a test account:
//   pricing   the plan cards, and the questions about a Stop and the credits
//   create    a new Free account: 10 credits today
//   ask       a build going on Medium, Stop pressed: the question that says the credits so far are charged
//   stopped   the answer after it, with what it cost; account: the same in the credit history
//   free      a Free account's Stop: no question, nothing charged
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-stop.mjs <outDir>
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { startStack, useOwnStack } from "./dev-env.mjs";

const root = resolve(import.meta.dirname, "../../..");
const out = process.argv[2] ?? join(root, ".impeccable/review/stop");
mkdirSync(out, { recursive: true });
const SIZES = [
  { name: "390", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "1440", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
];
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

// The mock Anthropic: one plain answer with as many output tokens as the build asked for (as test/stop-e2e.mjs).
const upstream = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const n = JSON.parse(body).max_tokens;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_shot", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 0, output_tokens: n, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }));
  });
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));

const [sitePort, apiPort, gamesPort, proxyPort] = await useOwnStack("stop", 4);
const stack = await startStack("stop", [sitePort, apiPort, gamesPort], {
  api: {
    AGENT_AUTH: "api",
    ANTHROPIC_API_KEY: "sk-ant-api-shots-only",
    ANTHROPIC_UPSTREAM: `http://127.0.0.1:${upstream.address().port}`,
    KEY_PROXY_PORT: String(proxyPort),
    KEY_PROXY_URL: `http://127.0.0.1:${proxyPort}`,
    FAKE_METER: "1",
    BETA_INVITE_ONLY: "",
    HEALTH_REPORT: "0",
    HQ_ALERT_URL: "",
    PADDLE_ENV: "",
    PADDLE_API_KEY: "",
  },
  site: { NEXT_PUBLIC_PADDLE_ENV: "sandbox", NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "test_shots" },
});
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: join(root, "apps/server"), encoding: "utf8" });
const api = async (email, method, path, body) => {
  const r = await fetch(stack.apiBase + path, { method, headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const stamp = Date.now().toString(36);
  for (const { name, ...opts } of SIZES) {
    const phone = name === "390";
    const signIn = async (email, path) => {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(stack.base + path, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.locator("#dev-email").waitFor({ timeout: 60_000 });
      await page.fill("#dev-email", email);
      await page.getByRole("button", { name: "Dev sign-in" }).click();
      return page;
    };
    const shot = async (page, what) => {
      // The dev server's Next.js badge is not part of the page.
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.waitForTimeout(500);
      const wide = await page.evaluate((w) => document.documentElement.scrollWidth - w, opts.viewport.width);
      ok(wide <= 1, `${name} ${what}: nothing wider than the screen`);
      await page.screenshot({ path: join(out, `${what}-${name}.png`) });
    };
    const chat = async (page) => {
      if (phone) await page.locator("#ws-tab-chat").tap({ timeout: 60_000 });
    };
    const stopButton = (page) => page.locator(".composer button", { hasText: "Stop" });

    // Pricing: the cards, then each question that speaks of the day or of a Stop.
    const ctx = await browser.newContext(opts);
    const pricing = await ctx.newPage();
    await pricing.goto(`${stack.base}/pricing`, { waitUntil: "load", timeout: 120_000 });
    await shot(pricing, "pricing-top");
    const free = pricing.getByText(/10 on your first day/).first();
    await free.scrollIntoViewIfNeeded();
    await shot(pricing, "pricing-free");
    await pricing.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const stopLine = pricing.getByText(/stop/i).last();
    await stopLine.scrollIntoViewIfNeeded();
    await shot(pricing, "pricing-stop");
    await ctx.close();

    // A new Free account: 10 today; and its Stop.
    const freeMail = `free-${name}-${stamp}@dev.test`;
    const create = await signIn(freeMail, "/create?prompt=" + encodeURIComponent("Make a match-3 puzzle game with cute fruit."));
    await create.locator(".make__balance").waitFor({ timeout: 60_000 });
    await create.locator(".make__balance").scrollIntoViewIfNeeded();
    const today = (await api(freeMail, "GET", "/me")).credits;
    ok(today.todayLeft === 10 && today.todayLimit === 10, `${name}: a new Free account has ${today.todayLeft} of ${today.todayLimit} today`);
    await shot(create, "create-free");
    await create.context().close();
    const fg = await api(freeMail, "POST", "/projects", { prompt: "METER:200000 A free runner LONG", model: "fast" });
    const fp = await signIn(freeMail, `/games/${fg.id}`);
    await chat(fp);
    await stopButton(fp).click({ timeout: 60_000 });
    await fp.locator(".msg--agent .bubble", { hasText: "Stopped" }).last().waitFor({ timeout: 30_000 });
    const freeSaid = await fp.locator(".msg--agent .bubble", { hasText: "Stopped" }).last().innerText();
    ok(!/cost \d/.test(freeSaid), `${name}: a Free Stop asks nothing and costs nothing: "${freeSaid.replace(/\s+/g, " ")}"`);
    await shot(fp, "free-stopped");
    await fp.context().close();

    // Medium: Stop asks first, then costs what it used.
    const mail = `paid-${name}-${stamp}@dev.test`;
    await api(mail, "GET", "/me");
    ok(admin("plan", mail, "medium").status === 0 && admin("grant", mail, "100").status === 0, `${name}: an account on Medium`);
    const g = await api(mail, "POST", "/projects", { prompt: "METER:600000 A runner where a fox jumps over logs LONG", model: "fast" });
    const page = await signIn(mail, `/games/${g.id}`);
    await chat(page);
    await stopButton(page).click({ timeout: 60_000 });
    const ask = page.locator(".composer .ask, .ask").first();
    await ask.waitFor({ timeout: 10_000 });
    ok(/credits it used so far are charged/.test(await ask.innerText()), `${name}: Stop asks: "${(await ask.innerText()).replace(/\s+/g, " ")}"`);
    const inside = await ask.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
    ok(inside, `${name}: the question is fully on the screen`);
    const sizes = await ask.locator("button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
    console.log(`       its buttons' heights: ${sizes.join(", ")} px`);
    await shot(page, "ask");
    await ask.getByRole("button", { name: "Stop it" }).click();
    await page.locator(".msg--agent .bubble", { hasText: "Stopped" }).last().waitFor({ timeout: 30_000 });
    const said = await page.locator(".msg--agent .bubble", { hasText: "Stopped" }).last().innerText();
    ok(/cost 5 credits/.test(said), `${name}: the answer: "${said.replace(/\s+/g, " ")}"`);
    await shot(page, "stopped");
    await page.goto(`${stack.base}/account`, { waitUntil: "domcontentloaded" });
    const line = page.getByText(/New game on Fast, stopped/).first();
    await line.waitFor({ timeout: 60_000 });
    await line.scrollIntoViewIfNeeded();
    await shot(page, "history");
    await page.context().close();
  }
} finally {
  await browser.close();
  stack.stop();
  upstream.close();
}
console.log(failures ? `\n${failures} failed` : `\nall passed; pictures in ${out}`);
process.exit(failures ? 1 : 0);
