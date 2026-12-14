"use client";

import { useState } from "react";
import type { AppStorePicture, AppStoreState } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Panel } from "@/components/ui/Panel";
import { PickTile } from "@/components/ui/PickTile";
import { Picture } from "@/components/ui/Picture";
import { Pulse } from "@/components/ui/Pulse";
import { TextButton } from "@/components/ui/TextButton";
import { appstore, SHOTS_MAX, SHOTS_MIN } from "@/content/appstore";
import { api, saveFile } from "@/lib/api";
import { useAppStorePicture } from "./useAppStorePicture";
import type { Save } from "./useAppStoreSave";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const shotNumber = (name: string) => Number(/(\d+)/.exec(name)?.[1] ?? 0);

/** The screenshots picked, in order, as the API counts them: the saved pick while every name in it is still in the set,
 * else the set's first ones (up to 10), without the start screen while a play screenshot is left. */
export function pickedShots(state: AppStoreState): string[] {
  const names = state.assets.shots.map((s) => s.name);
  const saved = state.progress.shots;
  if (saved && saved.length >= SHOTS_MIN && saved.every((n) => names.includes(n))) return saved;
  const play = state.assets.shots.filter((s) => !s.start).map((s) => s.name);
  return (play.length >= SHOTS_MIN ? play : names).slice(0, SHOTS_MAX);
}

/** Step 6's pictures: the 1024 icon the build uses (no alpha), the iPhone screenshots made by a capture of the game and
 * picked 1-10 in order, each downloadable, and Download all (listing.zip). */
export function ListingPictures({ state, projectId, save, onState }: { state: AppStoreState; projectId: string; save: Save; onState: (s: AppStoreState) => void }) {
  const t = appstore.listing;
  const a = state.assets;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stamp = a.madeAt;
  const [draft, setDraft] = useState<{ stamp: string | null; names: string[] } | null>(null);
  const saved = pickedShots(state);
  const picked = draft && draft.stamp === stamp ? draft.names : saved;
  const old = a.status === "done" && a.versionN !== null && a.versionN !== state.currentVersion;
  const made = a.status === "done" || ((a.status === "making" || a.status === "failed") && a.shots.length > 0);
  const none = a.leftToday <= 0;
  const tiles = [...a.shots].sort((x, y) => shotNumber(x.name) - shotNumber(y.name));

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      onState(await api.appstore.pictures(projectId));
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
      <Button look={look} disabled={none} busy={busy} busyLabel={appstore.starting} onClick={() => void make()}>
        {label}
      </Button>
      <span className="figures">{t.left(a.leftToday)}</span>
    </div>
  );

  return (
    <>
      <section className="playwiz__part" aria-labelledby="as-icon">
        <h3 id="as-icon" className="playwiz__h3">
          {t.icon.title}
        </h3>
        <p className="field-hint">{t.icon.size}</p>
        {a.icon ? <OnePicture projectId={projectId} picture={a.icon} stamp={String(a.icon.bytes)} what={t.icon.title.toLowerCase()} className="playwiz__icon" round="icon" /> : <p className="playwiz__text">{t.icon.none}</p>}
      </section>

      <section className="playwiz__part" aria-labelledby="as-shots">
        <h3 id="as-shots" className="playwiz__h3">
          {t.shots.title}
        </h3>
        <p className="field-hint">{t.shots.size(a.orientation !== "landscape")}</p>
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

        {made && a.shots.length > 0 && (
          <>
            <p className="playwiz__text" id="as-shots-how">
              {t.shots.pick}
            </p>
            <ul className="playwiz__shots" data-orientation={a.orientation ?? "portrait"} aria-describedby="as-shots-how">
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
            {a.shots.some((s) => s.start && !picked.includes(s.name)) && <p className="field-hint">{t.shots.startOut}</p>}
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
          </>
        )}
      </section>

      {a.icon && (
        <section className="playwiz__part" aria-labelledby="as-all">
          <h3 id="as-all" className="playwiz__h3">
            {t.all}
          </h3>
          <p className="playwiz__text">{t.allWhat}</p>
          <ActionButton label={t.all} busyLabel={t.gettingAll} run={async () => saveFile(await api.appstore.zip(projectId))} />
        </section>
      )}
    </>
  );
}

function OnePicture({ projectId, picture, stamp, what, className, round }: { projectId: string; picture: AppStorePicture; stamp: string | null; what: string; className?: string; round?: "icon" }) {
  const { picture: got, failed } = useAppStorePicture(projectId, picture.name, stamp);
  return (
    <div className={className}>
      <Picture src={got?.url ?? null} alt={what} width={picture.width} height={picture.height} round={round} waiting={failed ? appstore.listing.none : appstore.listing.loading} />
      <p className="figures playwiz__picmeta">
        {picture.width} × {picture.height} · {picture.format.toUpperCase()}
      </p>
      <TextButton look="standalone" disabled={!got} aria-label={appstore.listing.downloadWhat(what)} onClick={() => got && saveFile({ blob: got.blob, name: picture.name })}>
        {appstore.listing.download}
      </TextButton>
    </div>
  );
}

function Shot({ projectId, picture, stamp, n, order, full, onToggle }: { projectId: string; picture: AppStorePicture; stamp: string | null; n: number; order: number | null; full: boolean; onToggle: () => void }) {
  const { picture: got } = useAppStorePicture(projectId, picture.name, stamp);
  return (
    <>
      <PickTile src={got?.url ?? null} label={appstore.listing.shots.tile(n, order, picture.start)} width={picture.width} height={picture.height} order={order} disabled={full} onToggle={onToggle} />
      <TextButton look="standalone" disabled={!got} aria-label={appstore.listing.downloadWhat(`screenshot ${n}`)} onClick={() => got && saveFile({ blob: got.blob, name: picture.name })}>
        {appstore.listing.download}
      </TextButton>
    </>
  );
}
