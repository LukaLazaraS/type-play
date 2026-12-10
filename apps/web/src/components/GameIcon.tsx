"use client";

import { useReducedMotion } from "motion/react";
import Image, { getImageProps } from "next/image";
import type { Game } from "@/content/games";
import { AppIcon } from "@/components/ui/AppIcon";
import { Pressable } from "@/components/ui/Pressable";
import { useGameIcons } from "@/lib/look";
import { useLauncher } from "./Launcher";

/**
 * The home icon's picture at the width each screen needs: `sizes` follows `--icon` in globals.css
 * (.home), so a phone at 2x gets 160px and a 1x desktop 128px, not the 240px file. Low priority:
 * the first paint is the headline, and the icons shouldn't race the fonts for it.
 * The files are the 1024px originals (public/games/icons/, 2026-12-10: the 240px copies looked soft on a 2K screen), sent
 * at quality 88 (next.config `qualities`): flat colours and hard edges ring at Next's default 75. The srcset keeps only
 * `min`-`max` px (512: a 112px tile at 3x or a 4K screen): next/image would list every configured width up to 3840 for all eight
 * icons, ~0.8 KB more gzipped HTML, enough to push the home page past the first network round trip (Lighthouse FCP
 * +0.1-0.15 s, measured 2026-10-17).
 */
export function iconImage(src: string, sizes = "(max-width: 640px) 76px, (max-width: 1100px) 96px, 112px", min = 96, max = 512) {
  const { props } = getImageProps({
    src,
    alt: "",
    width: 1024,
    height: 1024,
    quality: 88,
    sizes,
    fetchPriority: "low",
  });
  const candidates = (props.srcSet ?? "").split(", ").filter((c) => {
    const w = parseInt(c.slice(c.lastIndexOf(" ") + 1), 10);
    return w >= min && w <= max;
  });
  const largest = candidates.at(-1)?.split(" ")[0] ?? props.src;
  return { ...props, src: largest, srcSet: candidates.join(", ") };
}

/** A home game as an app icon: name, then model and minutes in figures. Tap to open it; its icon zooms into the launcher. */
export function GameIcon({ game, stat }: { game: Game; stat?: string }) {
  const { open } = useLauncher();
  const reduce = useReducedMotion();
  // The icons look (lib/look.ts): the game's own app icon instead of the square cut of a screenshot.
  const icons = useGameIcons();
  return (
    <AppIcon
      // eslint-disable-next-line @next/next/no-img-element -- next/image's props, srcset trimmed
      picture={<img {...iconImage(icons && game.appIcon ? game.appIcon : game.icon)} alt="" />}
      name={game.name}
      stat={stat ?? `${game.tier} · ${game.minutes} min`}
      layoutId={reduce ? undefined : `game-${game.slug}`}
      onClick={(e) => open(game, e.currentTarget)}
      label={`Open ${game.name}`}
    />
  );
}

/** A game as a store listing: wide screenshot, name, the sentence that made it. */
export function Listing({ game }: { game: Game }) {
  const { open } = useLauncher();
  return (
    <Pressable className="listing" onClick={(e) => open(game, e.currentTarget)} aria-label={`Open ${game.name}`}>
      <Image src={game.image} alt="" width={1128} height={556} sizes="(max-width: 640px) 82vw, 420px" />
      <div className="listing__body">
        <div className="listing__meta">
          <b>{game.name}</b>
          <span className="figures">
            {game.tier} · {game.minutes} min
          </span>
        </div>
        <q>{game.prompt}</q>
      </div>
    </Pressable>
  );
}
