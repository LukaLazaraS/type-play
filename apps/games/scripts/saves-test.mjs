// Each game keeps its own saves (play.html `ownSaves`, launch check 2026-12-25): two games of the same title don't share a
// save, a game's versions do, and what a player saved while all games shared one place is carried over once.
//   npm run test:saves -w typeplay-games      (needs Godot, engine/4.7.2 and Edge; ~1 min)
// One tiny game under several ids: it prints the best score it finds, then saves 1000 more.
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, normalize, resolve } from "node:path";

const games = resolve(import.meta.dirname, "..");
const GODOT = process.env.GODOT_EXE || "C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe";
const { chromium } = createRequire(resolve(games, "../web/package.json"))("playwright");
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

const tmp = mkdtempSync(join(tmpdir(), "tp-saves-"));
const src = join(tmp, "game");
mkdirSync(src);
// Godot writes the ":" as "-" in the folder's name.
writeFileSync(join(src, "project.godot"), `config_version=5\n\n[application]\n\nconfig/name="Gem: Crush"\nrun/main_scene="res://main.tscn"\n\n[rendering]\n\nrenderer/rendering_method="gl_compatibility"\n`);
writeFileSync(join(src, "main.gd"), `extends Node2D
func _ready():
	var c := ConfigFile.new()
	c.load("user://save.cfg")
	var best: int = c.get_value("p", "best", 0)
	print("PROBE best ", best)
	c.set_value("p", "best", best + 1000)
	c.save("user://save.cfg")
`);
writeFileSync(join(src, "main.tscn"), `[gd_scene format=3]\n\n[ext_resource type="Script" path="res://main.gd" id="1"]\n\n[node name="Main" type="Node2D"]\nscript = ExtResource("1")\n`);
writeFileSync(join(src, "export_presets.cfg"), `[preset.0]\n\nname="Web"\nplatform="Web"\nrunnable=true\nexport_filter="all_resources"\ninclude_filter=""\nexclude_filter=""\nexport_path=""\n\n[preset.0.options]\n\nvariant/thread_support=false\n`);
for (const args of [["--import"], ["--export-pack", "Web", join(tmp, "index.pck")]]) spawnSync(GODOT, ["--headless", "--path", src, ...args], { windowsHide: true, timeout: 120_000 });
if (!existsSync(join(tmp, "index.pck"))) throw new Error("Godot made no pack");

const BUILDS = {
  "gemgemgem1-v1": "2026-12-01", "gemgemgem1-v2": "2027-02-01", // one game, two versions
  "gemgemgem2-v1": "2026-12-02", // another user's game of the same title
  "gemgemgem3-v1": "2027-02-01", // and one made after saves were no longer shared
  "gemgemgem4-v0": "2027-02-01", "gemgemgem4-v1": "2027-02-01", // a new game played before it was finished, then finished
  "show-racer-polished-v3": "2026-11-07", "showracer-v4": "2027-02-01", // a showcase game, and its version once a player owns it
};
const page0 = readFileSync(join(games, "play.html"), "utf8");
const shared = page0.replace("= await ownSaves(", '= "/userfs" || (');
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };
const srv = createServer((req, res) => {
  const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^[\\/]+/, "").replaceAll("\\", "/");
  const send = (type, body) => res.writeHead(200, { "content-type": type }).end(body);
  if (p === "play.html") return send("text/html", page0);
  if (p === "shared.html") return send("text/html", shared); // the loader as it was: every game in one place
  const build = /^builds\/([^/]+)\/(game\.json|index\.pck)$/.exec(p);
  if (build && BUILDS[build[1]] && build[2] === "game.json") return send("application/json", JSON.stringify({ name: "Renamed on the site", engine: "4.7.2", pack: "index.pck", built: BUILDS[build[1]] }));
  const file = build ? join(tmp, "index.pck") : /^engine\//.test(p) ? join(games, p) : null;
  if (!file || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[p.slice(p.lastIndexOf("."))] || "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ channel: "msedge", headless: true });
/** Plays one build in this browser profile: the best score it found. */
async function play(ctx, id, loader = "play.html") {
  const page = await ctx.newPage();
  let best = null;
  const errors = [];
  page.on("console", (m) => {
    const hit = /PROBE best (-?\d+)/.exec(m.text());
    if (hit) best = Number(hit[1]);
    else if (m.type() === "error") errors.push(m.text().slice(0, 160));
  });
  await page.goto(`http://127.0.0.1:${srv.address().port}/${loader}?g=${id}`);
  for (let i = 0; i < 240 && best === null; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(2000); // the engine writes the save to IndexedDB
  await page.close();
  if (best === null) console.log(`  ${id} printed nothing: ${errors.join(" | ")}`);
  return best;
}

try {
  console.log("a new player");
  let ctx = await browser.newContext();
  ok((await play(ctx, "gemgemgem1-v1")) === 0, "the first game starts at 0 (and saves 1000)");
  let b = await play(ctx, "gemgemgem2-v1");
  ok(b === 0, `another game of the same title starts at 0 too (${b})`);
  b = await play(ctx, "gemgemgem1-v2");
  ok(b === 1000, `the first game's next version has its save (${b})`);
  await ctx.close();

  console.log("a player with saves from when all games shared one place");
  ctx = await browser.newContext();
  if (shared === page0) throw new Error("play.html changed: this test's shared.html is not the old loader");
  await play(ctx, "gemgemgem1-v1", "shared.html");
  b = await play(ctx, "gemgemgem1-v2");
  ok(b === 1000, `their save is carried over (${b})`);
  b = await play(ctx, "gemgemgem1-v1");
  ok(b === 2000, `once: the next start goes on from the game's own (${b})`);
  b = await play(ctx, "gemgemgem2-v1");
  ok(b === 1000, `a game of that time and title keeps what it had, not what the first one saved since (${b})`);
  b = await play(ctx, "gemgemgem3-v1");
  ok(b === 0, `a game made later starts at 0 (${b})`);
  b = await play(ctx, "gemgemgem4-v0");
  ok(b === 0, `so does one played before it is finished (${b})`);
  b = await play(ctx, "gemgemgem4-v1");
  ok(b === 1000, `and the finished one has what was saved in it (${b})`);
  await ctx.close();

  console.log("a showcase game that a player's account now owns");
  ctx = await browser.newContext();
  await play(ctx, "show-racer-polished-v3");
  b = await play(ctx, "showracer-v4");
  ok(b === 1000, `keeps its players' saves (${b})`);
} catch (e) {
  ok(false, e.stack ?? String(e));
} finally {
  await browser.close();
  srv.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
