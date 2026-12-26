/** What the chat says for a build its player stopped: a first build (no game yet that could be unchanged), or a change. */
export const STOPPED_TEXT = {
  new: "Stopped. Nothing was charged.",
  edit: "Stopped. Your game is unchanged, and nothing was charged.",
};
export const isStopped = (text: string): boolean => text === STOPPED_TEXT.new || text === STOPPED_TEXT.edit;
