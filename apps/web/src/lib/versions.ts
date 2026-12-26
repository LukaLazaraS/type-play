// A game's versions as the pages keep them, from the API's answers and the live events (lib/api.ts watchProject).
import type { Project, Version } from "@typeplay/shared";

/** The versions with this one in: a new number joins them; the finished game of a new one takes the place of the game that
 * could be played before it was finished (the same number, another build; 2026-12-26). */
export const withVersion = (versions: Version[], v: Version) => (versions.some((x) => x.n === v.n) ? versions.map((x) => (x.n === v.n ? v : x)) : [...versions, v]);

/** A new game that can be played while the rest of it is built (2026-12-26): its message still runs and has its version. */
export const isEarly = (p: Pick<Project, "status" | "messages">) => p.status === "running" && p.messages.some((m) => m.role === "agent" && m.status === "running" && m.versionN != null);
