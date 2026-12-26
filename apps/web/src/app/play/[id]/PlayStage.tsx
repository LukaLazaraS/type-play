"use client";

import { useCallback, useRef } from "react";
import { GameIconImage } from "@/components/ui/GameIconImage";
import { useGameIcons } from "@/lib/look";
import type { Orientation } from "@typeplay/shared";
import { FullScreenPill, GameFrame, type GameFrameHandle } from "@/components/GameFrame";
import { ReportDialog, type ReportHandle } from "@/components/app/ReportDialog";
import { ReportGameButton } from "@/components/app/ReportGameButton";
import { FigureParts } from "@/components/ui/FigureParts";
import { howToPlay } from "@/content/games";
import { creditOf } from "@/content/ours";
import { playsWord } from "@/lib/format";
import { countPlay } from "@/lib/gallery";

/** A date the page shows: the words ("12 Nov 2026") and the day for <time> ("2026-11-12"). */
export type ShownDate = { text: string; iso: string };

/** The shared game in its frame: the name, its line (the owner's, else the AI's; 2026-11-20), its genre, Made with TypePlay and its plays, while it is in the gallery when
 * it went in and was last changed, Play, Full screen outside the game, and Report this game. The game's first start on
 * this page view counts one play. */
export function PlayStage({
  icon,
  id,
  buildId,
  name,
  pitch,
  orientation,
  fits,
  poster,
  shot,
  plays,
  genre,
  dates,
}: {
  id: string;
  buildId: string;
  name: string;
  /** The game's icon (a URL): beside the name in the icons look (lib/look.ts). */
  icon?: string | null;
  /** Its public line, one sentence of at most 150 letters, or null (no line yet: the name and the figures only). */
  pitch?: string | null;
  orientation: Orientation;
  /** It fills every screen: no turn-your-phone hint. */
  fits: boolean;
  poster?: string;
  /** Its picture of play (a URL), when the build has one: under our Play in the icons look instead of the start screen,
   * whose own Play button sat under ours (2026-12-10). */
  shot?: string | null;
  plays: number;
  /** Its genre's name ("Tower defence"), or null. */
  genre?: string | null;
  /** A gallery game's dates (server-rendered): in the gallery since, and updated when a later day. None on a link-only
   * page. */
  dates?: { listed: ShownDate; updated: ShownDate | null } | null;
}) {
  const frame = useRef<GameFrameHandle>(null);
  const full = useRef<HTMLButtonElement>(null);
  const report = useRef<ReportHandle>(null);
  const counted = useRef(false);
  const onReady = useCallback(() => {
    if (counted.current) return; // Try again, or a new frame after an error: still one play per page view
    counted.current = true;
    countPlay(id);
  }, [id]);
  const icons = useGameIcons();
  return (
    <section className="widget widget--ink play__stage" aria-labelledby="play-name" data-pitch={pitch ? "" : undefined}>
      <header className="play__bar">
        <div className="play__titles">
          {icons && icon ? (
            <div className="play__name-row">
              <GameIconImage src={icon} size={48} className="play__icon" />
              <h1 id="play-name" className="title play__name">
                {name}
              </h1>
            </div>
          ) : (
            <h1 id="play-name" className="title play__name">
              {name}
            </h1>
          )}
          {pitch && <p className="play__pitch">{pitch}</p>}
          <p className="figures play__by">
            <FigureParts parts={[genre, creditOf(id), plays > 0 ? playsWord(plays) : null]} />
          </p>
          {dates && (
            // Like the line above, each date a box of its own with its dot: whole unless it alone is wider than the line.
            <p className="figures play__dates">
              <span className="parts__part">
                In the gallery since{" "}
                <span className="play__date">
                  <time dateTime={dates.listed.iso}>{dates.listed.text}</time>
                  {dates.updated && "\u00a0·"}
                </span>
              </span>
              {dates.updated && (
                <>
                  {" "}
                  <span className="parts__part">
                    updated{" "}
                    <span className="play__date">
                      <time dateTime={dates.updated.iso}>{dates.updated.text}</time>
                    </span>
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <FullScreenPill ref={full} onClick={() => frame.current?.fullscreen()} />
      </header>
      <div className="play__frame" data-orientation={orientation}>
        <GameFrame ref={frame} slug={buildId} poster={(icons && shot) || poster} name={name} orientation={orientation} fits={fits} mode="click" onReady={onReady} returnFocus={full} />
      </div>
      <div className="play__foot">
        <p className="play__how">{howToPlay}</p>
        <ReportGameButton onClick={() => report.current?.open({ id, name })} />
      </div>
      <ReportDialog ref={report} />
    </section>
  );
}
