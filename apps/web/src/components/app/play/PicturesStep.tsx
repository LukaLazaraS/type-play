"use client";

import { useState } from "react";
import type { PlayPicture, PlayState } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Panel } from "@/components/ui/Panel";
import { PickTile } from "@/components/ui/PickTile";
import { Picture } from "@/components/ui/Picture";
import { Pulse } from "@/components/ui/Pulse";
import { TextButton } from "@/components/ui/TextButton";
import { play, SHOTS_MAX, SHOTS_MIN } from "@/content/play";
import { api, saveFile } from "@/lib/api";
import { usePlayPicture } from "./usePlayPicture";
import type { Save } from "./usePlaySave";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** shot-3.png → 3: the capture's own order. */
const shotNumber = (name: string) => Number(/(\d+)/.exec(name)?.[1] ?? 0);

/** The screenshots picked, in order, as the API counts them: the saved pick while every name in it is still in the set
 * (and it has 2 or more), else the set's first 8 in its order. */
export function pickedShots(state: PlayState): string[] {
  const names = state.assets.shots.map((s) => s.name);
  const saved = state.progress.shots;
  if (saved && saved.length >= SHOTS_MIN && saved.every((n) => names.includes(n))) return saved;
  return names.slice(0, SHOTS_MAX);
}

/** Step 4: the icon (at once), then the feature graphic and screenshots made by a capture of the game (about a minute),
 * the screenshots picked in order, each picture downloadable, and all of them with the texts as one .zip. */
export function PicturesStep({ state, projectId, save, onState }: { state: PlayState; projectId: string; save: Save; onState: (s: PlayState) => void }) {
  const t = play.pictures;
  const a = state.assets;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stamp = a.madeAt;
  // A pick under 2 can't be saved (Play needs 2): it is kept here, with the line saying so, until a second one is
  // picked; a reload shows the last pick that could be saved. A new set of pictures starts from the saved pick again.
  const [draft, setDraft] = useState<{ stamp: string | null; names: string[] } | null>(null);
  const saved = pickedShots(state);
  const picked = draft && draft.stamp === stamp ? draft.names : saved;
  const old = a.status === "done" && a.versionN !== null && a.versionN !== state.currentVersion;
  const made = a.status === "done" || ((a.status === "making" || a.status === "failed") && a.shots.length > 0);
  const none = a.leftToday <= 0;
  // The API lists the picked screenshots first; the tiles keep the capture's order, so none moves under a finger.
  const tiles = [...a.shots].sort((x, y) => shotNumber(x.name) - shotNumber(y.name));

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      onState(await api.play.pictures(projectId));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (name: string) => {
    const now = picked.includes(name) ? picked.filter((n) => n !== name) : picked.length >= SHOTS_MAX ? picked : [...picked, name];
    if (now.length >= SHOTS_MIN) {
      setDraft(null);
      save({ shots: now });
    } else setDraft({ stamp, names: now });
  };

  const makeButton = (label: string, look: "hot" | "quiet") => (
    <div className="playwiz__action">
      <Button look={look} disabled={none} busy={busy} busyLabel={play.starting} onClick={() => void make()}>
        {label}
      </Button>
      <span className="figures">{t.left(a.leftToday)}</span>
    </div>
  );

  return (
    <>
      <section className="playwiz__part" aria-labelledby="play-icon">
        <h3 id="play-icon" className="playwiz__h3">
          {t.icon.title}
        </h3>
        <p className="field-hint">{t.icon.size}</p>
        {a.icon ? <OnePicture projectId={projectId} picture={a.icon} stamp={`${a.icon.bytes}`} what={t.icon.title.toLowerCase()} className="playwiz__icon" round="icon" /> : <p className="playwiz__text">{t.icon.none}</p>}
      </section>

      <section className="playwiz__part" aria-labelledby="play-make">
        <h3 id="play-make" className="playwiz__h3">
          {t.makeTitle}
        </h3>
        {a.status === "making" ? (
          <Panel className="playwiz__live">
            <p className="playwiz__live-line">
              <Pulse />
              <b role="status">{t.making}</b>
            </p>
            <p className="field-hint">{t.makingLine}</p>
          </Panel>
        ) : a.status === "failed" ? (
          <>
            <ErrorLine>{a.failMessage ?? t.failed}</ErrorLine>
            {makeButton(t.again, "hot")}
          </>
        ) : a.status === "none" ? (
          <>
            <p className="playwiz__text">{t.makeWhat}</p>
            {makeButton(t.make, "hot")}
          </>
        ) : old ? (
          <>
            <Callout>{t.old(a.versionN!, state.currentVersion)}</Callout>
            {makeButton(t.again, "hot")}
          </>
        ) : (
          <>
            <p className="field-hint">{t.makeWhat}</p>
            {makeButton(t.again, "quiet")}
          </>
        )}
        {error && <ErrorLine>{error}</ErrorLine>}
      </section>

      {made && a.feature && (
        <section className="playwiz__part" aria-labelledby="play-feature">
          <h3 id="play-feature" className="playwiz__h3">
            {t.feature.title}
          </h3>
          <p className="field-hint">{t.feature.size}</p>
          <OnePicture projectId={projectId} picture={a.feature} stamp={stamp} what={t.feature.title.toLowerCase()} className="playwiz__feature" />
        </section>
      )}

      {made && a.shots.length > 0 && (
        <section className="playwiz__part" aria-labelledby="play-shots">
          <h3 id="play-shots" className="playwiz__h3">
            {t.shots.title}
          </h3>
          <p className="field-hint">{t.shots.size(a.orientation !== "landscape")}</p>
          <p className="playwiz__text" id="play-shots-how">
            {t.shots.pick}
          </p>
          <ul className="playwiz__shots" data-orientation={a.orientation ?? "portrait"} aria-describedby="play-shots-how">
            {tiles.map((s, i) => {
              const order = picked.indexOf(s.name);
              return (
                <li key={s.name} className="playwiz__shot">
                  <Shot projectId={projectId} picture={s} stamp={stamp} n={i + 1} order={order < 0 ? null : order + 1} full={order < 0 && picked.length >= SHOTS_MAX} onToggle={() => toggle(s.name)} />
                </li>
              );
            })}
          </ul>
          <p className="figures playwiz__count" role="status">
            {t.shots.picked(picked.length)}
          </p>
          {picked.length < SHOTS_MIN && <ErrorLine>{t.shots.tooFew}</ErrorLine>}
          {picked.length >= SHOTS_MAX && a.shots.length > SHOTS_MAX && <p className="field-hint">{t.shots.tooMany}</p>}
          {(state.progress.shots !== null || draft) && (
            <TextButton
              look="standalone"
              onClick={() => {
                setDraft(null);
                save({ shots: null });
              }}
            >
              {t.shots.reset}
            </TextButton>
          )}
          <p className="field-hint">{t.shots.big}</p>
          <p className="field-hint">{t.words}</p>
        </section>
      )}

      {a.icon && (
        <section className="playwiz__part" aria-labelledby="play-all">
          <h3 id="play-all" className="playwiz__h3">
            {t.all}
          </h3>
          <p className="playwiz__text">{t.allWhat}</p>
          <ActionButton label={t.all} busyLabel={t.gettingAll} run={async () => saveFile(await api.play.zip(projectId))} />
        </section>
      )}
    </>
  );
}

/** A picture with its own Download under it (the bytes already fetched to show it). */
function OnePicture({ projectId, picture, stamp, what, className, round }: { projectId: string; picture: PlayPicture; stamp: string | null; what: string; className?: string; round?: "icon" }) {
  const { picture: got, failed } = usePlayPicture(projectId, picture.name, stamp);
  return (
    <div className={className}>
      <Picture src={got?.url ?? null} alt={what} width={picture.width} height={picture.height} round={round} waiting={failed ? play.pictures.none : play.pictures.loading} />
      <p className="figures playwiz__picmeta">
        {picture.width} × {picture.height} · {picture.format.toUpperCase()}
      </p>
      <TextButton look="standalone" disabled={!got} aria-label={play.pictures.downloadWhat(what)} onClick={() => got && saveFile({ blob: got.blob, name: picture.name })}>
        {play.pictures.download}
      </TextButton>
    </div>
  );
}

function Shot({ projectId, picture, stamp, n, order, full, onToggle }: { projectId: string; picture: PlayPicture; stamp: string | null; n: number; order: number | null; full: boolean; onToggle: () => void }) {
  const { picture: got } = usePlayPicture(projectId, picture.name, stamp);
  return (
    <>
      <PickTile src={got?.url ?? null} label={play.pictures.shots.tile(n, order)} width={picture.width} height={picture.height} order={order} disabled={full} onToggle={onToggle} />
      <TextButton look="standalone" disabled={!got} aria-label={play.pictures.downloadWhat(`screenshot ${n}`)} onClick={() => got && saveFile({ blob: got.blob, name: picture.name })}>
        {play.pictures.download}
      </TextButton>
    </>
  );
}
