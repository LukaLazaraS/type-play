"use client";

import { useState } from "react";
import type { AndroidState, PlayState, Project } from "@typeplay/shared";
import { Setup } from "@/components/app/android/Setup";
import { KeyDownload } from "@/components/app/android/KeyCard";
import { Address } from "@/components/ui/Address";
import { CopyButton } from "@/components/ui/CopyButton";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { android } from "@/content/android";
import { play } from "@/content/play";

/** Step 2: the app's name, its package name (to copy), the upload key to download, and what to do if it is lost. Before
 * Android is set up, the Android page's own setup form. */
export function KeyStep({ project, state, onSetUp, onKeyDownloaded }: { project: Project; state: PlayState | null; onSetUp: (s: AndroidState) => void; onKeyDownloaded: () => void }) {
  const t = play.key;
  const [lost, setLost] = useState(false);
  if (!state) {
    return (
      <section className="playwiz__part" aria-labelledby="play-setup">
        <h3 id="play-setup" className="playwiz__h3">
          {t.setupTitle}
        </h3>
        <p className="playwiz__text">{t.setupLead}</p>
        <Setup project={project} bare onDone={(s) => onSetUp(s)} />
      </section>
    );
  }
  const app = state.app;
  return (
    <>
      <dl className="playwiz__facts">
        <div>
          <dt>{t.appName}</dt>
          <dd>
            <b className="playwiz__value">{app.appName}</b>
            <span className="field-hint">{t.appNameHint}</span>
          </dd>
        </div>
        <div>
          <dt>{t.packageName}</dt>
          <dd>
            <span className="figures playwiz__package">
              <Address value={app.packageName} />
            </span>
            <CopyButton value={app.packageName} what={play.console.copyWhat(play.console.values.packageName)} />
            <span className="field-hint">{t.packageWhat}</span>
            <span className="field-hint">{t.packageLock}</span>
          </dd>
        </div>
      </dl>
      <TextLink href={`/games/${project.id}/android`} standalone>
        {t.change}
      </TextLink>

      <section className="playwiz__part" aria-labelledby="play-key">
        <h3 id="play-key" className="playwiz__h3">
          {t.keyTitle}
        </h3>
        <p className="playwiz__text">{t.keyText}</p>
        {state.key && <KeyDownload projectId={project.id} info={state.key} onDownloaded={onKeyDownloaded} />}
        <TextButton look="standalone" aria-expanded={lost} aria-controls="play-key-lost" onClick={() => setLost((v) => !v)}>
          {t.lostTitle}
        </TextButton>
        {lost && (
          <p id="play-key-lost" className="playwiz__text">
            {android.key.lost}
          </p>
        )}
        <p className="field-hint">{t.verify}</p>
      </section>
    </>
  );
}
