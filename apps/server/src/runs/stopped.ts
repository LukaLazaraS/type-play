/** What the chat says for a build its player stopped: a first build (no game yet that could be unchanged), or a change. */
export const STOPPED_TEXT = {
  new: "Stopped. Nothing was charged.",
  edit: "Stopped. Your game is unchanged, and nothing was charged.",
};
/** The same on a paid plan, where a stopped build is charged the AI it used until then (docs/pricing.md, 2026-12-26). */
export function stoppedText(kind: "new" | "edit", credits: number): string {
  if (!(credits > 0)) return STOPPED_TEXT[kind];
  const cost = `The AI it used until then cost ${credits} ${credits === 1 ? "credit" : "credits"}.`;
  return kind === "new" ? `Stopped. ${cost}` : `Stopped. Your game is unchanged. ${cost}`;
}
/**
 * The same once a first build's playable core is the player's (2026-12-26, runs.service `publishCore`): the game stays, and
 * making it is charged on every plan. The answer is a finished one then (done, with its version), never a failed one.
 */
export function stoppedWithGame(paid: boolean, credits: number): string {
  const yours = "Stopped. Your game is yours to play.";
  if (!(credits > 0)) return `${yours} Nothing was charged.`;
  return `${yours} ${paid ? "The AI it used until then" : "Building it"} cost ${credits} ${credits === 1 ? "credit" : "credits"}.`;
}
const CHARGED = /^Stopped\. (?:Your game is unchanged\. )?The AI it used until then cost [\d.]+ credits?\.$/;
export const isStopped = (text: string): boolean => text === STOPPED_TEXT.new || text === STOPPED_TEXT.edit || CHARGED.test(text);
