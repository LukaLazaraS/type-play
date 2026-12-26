// The gallery's games that TypePlay's agent didn't build (2026-12-26): LazaraGames' own store games, played here like every
// other game. "Made with TypePlay" would not be true of them, so their page, link preview and share text say whose they
// are. Their list is the API's (apps/server/src/gallery/showcase-list.ts, `staysOurs`); Black Hole Galaxy keeps its line.
const OURS = new Set(["showwheel", "showpress"]);

/** The credit among a game's figures: "Arcade · Made with TypePlay". */
export const creditOf = (id: string) => (OURS.has(id) ? "By the makers of TypePlay" : "Made with TypePlay");

/** The same inside a sentence: "Play Sky Stack, a game made with TypePlay". */
export const gameBy = (id: string) => (OURS.has(id) ? "a game by the makers of TypePlay" : "a game made with TypePlay");

/** The words before the wordmark on the link preview. */
export const creditLead = (id: string) => (OURS.has(id) ? "By the makers of" : "Made with");

/** The link from a game's page to the gallery. */
export const moreOf = (id: string) => (OURS.has(id) ? "Games made with TypePlay" : "More games made with TypePlay");
