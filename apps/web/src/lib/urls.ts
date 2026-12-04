// Addresses on the games origin (typeplay.dev live), for server and client code alike.
import { site } from "@/content/site";

/** A user's build's picture of its start screen (published with the build when the check made one). */
export const posterUrl = (buildId: string) => `${site.gamesOrigin}/builds/${encodeURIComponent(buildId)}/poster.png`;

/** A build's picture of play (2026-12-04: the gallery card's picture in the icons look). */
export const playShotUrl = (buildId: string) => `${site.gamesOrigin}/builds/${encodeURIComponent(buildId)}/play.png`;

/** A game's icon (GalleryGame.icon / PublicGame.icon: a path on the games origin, the owner's own or the build's). */
export const gameIconUrl = (path: string) => `${site.gamesOrigin}/${path.split("/").map(encodeURIComponent).join("/")}`;
