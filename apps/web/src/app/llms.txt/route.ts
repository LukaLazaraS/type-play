import { connection } from "next/server";
import { app } from "@/content/app";
import { llmsText, type LlmsGame } from "@/content/llms";
import { galleryFirst, UNAVAILABLE } from "@/lib/public";

/** How many of the gallery's most played games llms.txt lists (its first page holds them). */
const GALLERY_GAMES = 12;

/** The list as last read, kept KEEP_MS in this server's memory (the live site is one process), so a crawler reading
 * llms.txt often asks the API once a minute at most; an API that doesn't answer keeps the last list. */
const KEEP_MS = 60_000;
let kept: { at: number; games: LlmsGame[] } | null = null;

async function galleryGames(): Promise<LlmsGame[]> {
  // At request time, kept list or not (Cache Components would otherwise build the answer once).
  await connection();
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.games;
  const page = await galleryFirst("popular");
  if (page === UNAVAILABLE) return kept?.games ?? [];
  kept = { at: Date.now(), games: page.games.slice(0, GALLERY_GAMES).map((g) => ({ id: g.id, name: g.name, genre: g.genre })) };
  return kept.games;
}

// /llms.txt (content/llms.ts): the site for AI assistants. In app builds also the gallery's most played games, read from
// the API at request time like the sitemap; an API that doesn't answer leaves them out, never an error.
export async function GET() {
  const games = app.enabled ? await galleryGames() : [];
  return new Response(llmsText(games, app.enabled), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
