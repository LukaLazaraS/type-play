"use client";

import { useState } from "react";
import type { AndroidBuild, PlayState, Project } from "@typeplay/shared";
import { Checks } from "@/components/app/android/Checks";
import { useNow } from "@/components/app/useNow";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Panel } from "@/components/ui/Panel";
import { Pulse } from "@/components/ui/Pulse";
import { android } from "@/content/android";
import { play } from "@/content/play";
import { api, saveFile } from "@/lib/api";
import { clock, sizeWord } from "@/lib/format";

const ACTIVE: AndroidBuild["status"][] = ["queued", "running", "signing"];
const daysLeft = (iso: string, now: number) => Math.round((Date.parse(iso) - now) / 86_400_000);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** A build as it stands now: a done one past its 30 days is expired, even before the API's hourly sweep (or while
 * this page stays open past the moment). */
export const aabStatus = (b: AndroidBuild, now: number): AndroidBuild["status"] => (b.status === "done" && b.expiresAt && Date.parse(b.expiresAt) <= now ? "expired" : b.status);

/** Step 3: the AAB of the version playing now: build it (live, over the game's event stream), download it, its checks. */
export function AabStep({ project, state, now, onBuild }: { project: Project; state: PlayState; now: number; onBuild: (b: AndroidBuild) => void }) {
  const t = play.aab;
  const aab = state.aab;
  const status = aab ? aabStatus(aab, now) : null;
  const active = !!status && ACTIVE.includes(status);
  const tick = useNow(active);
  const [busy, setBusy] = useState<"build" | "stop" | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gameBuilding = project.status === "running";

  const run = async (what: NonNullable<typeof busy>, go: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await go();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };
  const build = () => run("build", async () => onBuild(await api.android.build(project.id, { format: "aab" })));
  const stop = () => run("stop", async () => onBuild(await api.android.cancel(project.id, aab!.id)));
  const download = () => run("download", async () => saveFile(await api.android.download(project.id, aab!.id, "game.aab")));

  const buildButton = (label: string, look: "hot" | "quiet" = "hot") => (
    <div className="playwiz__action">
      <Button look={look} disabled={gameBuilding || (busy !== null && busy !== "build")} busy={busy === "build"} busyLabel={play.starting} onClick={() => void build()}>
        {label}
      </Button>
      <span className="figures">{t.time}</span>
    </div>
  );

  let body;
  if (!aab || status === "cancelled") {
    const older = state.olderAab;
    body = (
      <>
        {older && <Callout>{t.older(older.versionN, state.currentVersion)}</Callout>}
        {buildButton(older ? t.buildThis : t.build)}
      </>
    );
  } else if (active) {
    const since = aab.startedAt ?? aab.queuedAt;
    const word = (t.live[aab.status] ?? "") + (aab.status === "queued" && aab.queue && aab.queue.position > 0 ? `: ${t.ahead(aab.queue.position)}` : "");
    body = (
      <Panel className="playwiz__live" data-status={aab.status}>
        <p className="playwiz__live-line">
          <Pulse />
          <b role="status">{word}</b>
          {since && <span className="figures">{clock(since, tick)}</span>}
          <span className="figures">{t.time}</span>
        </p>
        <p className="field-hint">{t.leave}</p>
        <Button look="quiet" size="small" busy={busy === "stop"} busyLabel={t.stopping} onClick={() => void stop()}>
          {t.stop}
        </Button>
      </Panel>
    );
  } else if (status === "done") {
    const meta = [`version ${aab.versionN}`, `build ${aab.versionCode} (${aab.versionName})`, aab.bytes != null ? sizeWord(aab.bytes) : null, aab.expiresAt ? android.builds.expires(daysLeft(aab.expiresAt, now)) : null].filter(Boolean).join(" · ");
    body = (
      <>
        <Callout mark="check">{t.ready}</Callout>
        <p className="figures playwiz__meta">{meta}</p>
        <Button busy={busy === "download"} busyLabel={t.downloading} onClick={() => void download()}>
          {t.download}
        </Button>
        <section className="playwiz__part" aria-labelledby="play-aab-checks">
          <h3 id="play-aab-checks" className="playwiz__h3">
            {android.builds.checks}
          </h3>
          <p className="field-hint">{t.checks}</p>
          <Checks checks={aab.checks} />
        </section>
        <p className="field-hint">{t.update}</p>
      </>
    );
  } else if (status === "failed") {
    body = (
      <>
        <ErrorLine>{aab.failMessage ?? t.failed}</ErrorLine>
        {aab.failCode === "game" ? (
          <ButtonLink href={`/games/${project.id}`}>{t.chat}</ButtonLink>
        ) : (
          buildButton(t.again)
        )}
      </>
    );
  } else {
    // expired
    body = (
      <>
        <p className="playwiz__text">{t.expired}</p>
        {buildButton(t.rebuild)}
      </>
    );
  }

  return (
    <>
      <p className="playwiz__text">{t.current(state.currentVersion)}</p>
      {body}
      {gameBuilding && <p className="field-hint">{t.gameBuilding}</p>}
      {error && <ErrorLine>{error}</ErrorLine>}
    </>
  );
}
