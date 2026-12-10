"use client";

// The icons look (2026-12-04, HQ job typeplay-game-icons): the home page's games as their app icons, and the gallery's
// cards as a picture of play with the game's icon beside its name. Built beside the current look until Luka picks:
// off unless NEXT_PUBLIC_GAME_ICONS=1, and on localhost either look opens without a rebuild: `?look=icons` or
// `?look=classic` on any page, kept in a cookie (tp_look, 30 days) so the next pages follow.
import { useEffect, useSyncExternalStore } from "react";
import { gameIconUrl, playShotUrl, posterUrl } from "@/lib/urls";

const DEFAULT = process.env.NEXT_PUBLIC_GAME_ICONS === "1";
const COOKIE = "tp_look";

function fromQuery(): "icons" | "classic" | null {
  const q = new URLSearchParams(window.location.search).get("look");
  return q === "icons" || q === "classic" ? q : null;
}

function read(): boolean {
  const q = fromQuery();
  if (q) return q === "icons";
  const c = new RegExp(`(?:^|; )${COOKIE}=(icons|classic)`).exec(document.cookie)?.[1];
  return c ? c === "icons" : DEFAULT;
}

const subscribe = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  return () => window.removeEventListener("popstate", cb);
};

/** True when the icons look is on for this visitor (the server's render follows the env default). */
export function useGameIcons(): boolean {
  const on = useSyncExternalStore(subscribe, read, () => DEFAULT);
  useEffect(() => {
    const q = fromQuery();
    if (q) document.cookie = `${COOKIE}=${q}; path=/; max-age=2592000; samesite=lax`;
  }, []);
  return on;
}

/** A game's pictures in the look this visitor sees: the gallery card's and the play frame's picture (the icons look: a
 * picture of play when the build has one, so the only Play on it is ours, never the start screen's own button; classic:
 * the start screen), its icon beside the name (icons look only) and whether the picture covers the card (`crop`). */
export function useGameLook(game: { buildId: string; poster: boolean; shot?: boolean; icon?: string | null }) {
  const icons = useGameIcons();
  const crop = icons && !!game.shot;
  return {
    picture: crop ? playShotUrl(game.buildId) : game.poster ? posterUrl(game.buildId) : null,
    icon: icons && game.icon ? gameIconUrl(game.icon) : null,
    crop,
  };
}
