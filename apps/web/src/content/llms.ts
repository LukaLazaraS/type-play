// /llms.txt (llmstxt.org): what TypePlay is for an AI assistant that reads the site, in Markdown. Every number comes from
// site.ts (the pricing page's own source, held to the API by numbers-check.mjs) or compare.ts (sourced, dated rival
// facts), never typed here (scripts/compare-check.mjs). No llms-full.txt: the spec defines only llms.txt, and the site's
// pages are few and linked from it. The gallery's games are read from the API at request time (app/llms.txt/route.ts).
import { rivals } from "./compare";
import { genreName } from "./gallery";
import { credits, plans, site } from "./site";

const url = `https://${site.domain}`;
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const count = (n: number) => n.toLocaleString("en-US");
const and = (items: string[]) => items.join(", ").replace(/, ([^,]*)$/, " and $1");

/** A player's game name inside a Markdown link's words: its brackets and backslashes escaped, so the link stays whole. */
const linkWords = (name: string) => name.replace(/[\\[\]]/g, (c) => `\\${c}`);

/** A gallery game as the list names it. */
export type LlmsGame = { id: string; name: string; genre: keyof typeof genreName | null };

export function llmsText(games: LlmsGame[], gallery: boolean): string {
  const t = credits.typical;
  const lines = [
    `# ${site.name}`,
    "",
    `> ${site.name} (${site.domain}) makes a game from one sentence. You describe the game you want, an AI builds it in minutes, you play it in your browser straight away, change it by chatting, and take it to Android as an app. Every game is a real Godot project, and it belongs to the person who made it.`,
    "",
    "Key facts:",
    "",
    `- Made for games only, 2D and 3D, in genres such as ${and(Object.values(genreName).map((g) => g.toLowerCase()))}.`,
    "- The user picks the AI for each message: Fast, Smart or Best. Every paid plan has all three; the plan only sets how many credits you get.",
    `- Each message spends credits for the work it did: a Fast change usually ${t.fastEdit}, a Fast new game ${t.fastGame}, a Smart new game ${t.smartGame}, a Best new game ${t.bestGame}. An estimate shows before it runs, and a build that fails gives its credits back.`,
    `- Plans, in US dollars a month, tax added at checkout by Paddle (the merchant of record): ${plans
      .map((p) => (p.price === 0 ? `${p.name} ${usd(0)} (${count(p.credits)} credits a month, up to ${count(credits.freePerDay)} a day, Fast only, no export, a small badge in the game)` : `${p.name} ${usd(p.price)} (${count(p.credits)} credits)`))
      .join(", ")}. A credit pack is ${usd(credits.pack.price)} for ${count(credits.pack.credits)} credits, usable for ${count(credits.pack.months)} months. Free needs no card.`,
    `- Refunds: within ${count(site.refundDays)} days of a payment, the credits not used.`,
    "- Your game is yours: the terms give you the code and art made for it and the exported builds; TypePlay takes no share of what it earns. Publish it anywhere under your own name.",
    "- Android: an APK and an AAB with its signing key on every paid plan, and a step-by-step guide to publishing on Google Play.",
    "- Windows: one .exe of the game on every paid plan, and a step-by-step guide to a Steam page (store pictures at Steam's sizes, texts, the answers to Steam's AI questions, the SteamPipe upload script); the owner uploads from their own Steamworks account. iPhone exports are not available yet.",
    "- Sliders change a game's numbers (speed, gravity, spawn rate) in seconds, with no AI and no credits. Every change is a version you can go back to.",
    `- Share gives a link anyone can open with no account; games can be listed in a public gallery.`,
    `- Contact: ${site.email}.`,
    "",
    "## Pages",
    "",
    `- [Home](${url}/): what ${site.name} is, with games made on it`,
    `- [Pricing](${url}/pricing): the plans, what credits buy, and the questions people ask`,
    `- [Make a game](${url}/create): start from one sentence`,
    ...(gallery ? [`- [Explore games](${url}/explore): the public gallery, games people made, free to play in the browser`] : []),
    `- [Comparisons](${url}/alternatives): ${site.name} beside other AI game and app makers, each fact sourced and dated`,
    "",
    "## Comparisons",
    "",
    ...rivals.map((r) => `- [${site.name} vs ${r.name}](${url}/alternatives/${r.slug}): ${r.name} is ${r.kind}. ${r.pickThem} ${r.pickUs}`),
    ...(gallery && games.length
      ? ["", "## Gallery", "", ...games.map((g) => `- [${linkWords(g.name)}](${url}/play/${g.id}): ${g.genre ? `${genreName[g.genre]}, made` : "Made"} with ${site.name}, free to play in the browser`)]
      : []),
    "",
    "## Optional",
    "",
    `- [Terms](${url}/terms): who owns a game ("Your games are yours"), plans and payment`,
    `- [Privacy](${url}/privacy): what we collect and why`,
    `- [Refunds](${url}/refunds): unused credits back within ${count(site.refundDays)} days`,
    "",
  ];
  return lines.join("\n");
}
