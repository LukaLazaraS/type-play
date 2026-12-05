"use client";

import { useRef, useState } from "react";
import { GameController } from "@phosphor-icons/react";
import type { Project } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { FileButton } from "@/components/ui/FileButton";
import { IconTile } from "@/components/ui/IconTile";
import { gameIcon as t } from "@/content/app";
import { api } from "@/lib/api";
import { estimateWord } from "@/lib/format";
import { ICON_ACCEPT, iconFileProblem, NEW_ICON_MESSAGE } from "@/lib/icon";
import { refreshMe, useSession } from "@/lib/session";
import { gameIconUrl, posterUrl } from "@/lib/urls";
import { useEstimates } from "./useEstimates";

/** The model and effort New icon is sent on: the icon step is a small Fast call (packages/agent/tools/icon.mjs, Haiku at
 * low effort), so its estimate is a small change's on Fast at low effort. */
const MODEL = "fast" as const;
const EFFORT = "low" as const;

type Busy = "make" | "upload" | "remove" | null;

/**
 * The Share menu's Icon part (2026-12-05), the owner's: the game's icon as its page, the gallery and the phone show it,
 * whose it is, and three actions. **New icon** sends the icon-only change "Make a new icon for this game." through the
 * chat, like any message (it shows in the chat and is charged by what it cost; its estimate is said under the buttons
 * before it is pressed, as the composer says a message's). **Upload** takes a PNG, JPEG or WebP up to 8 MB (checked here
 * first, then by the API, which cuts it square and drops its metadata). **Remove** goes back to the AI's icon, or none.
 */
export function IconPart({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const session = useSession();
  const plan = session.status === "in" ? (session.me?.plan ?? null) : null;
  const estimate = useEstimates("edit", plan, EFFORT)[MODEL];
  const [busy, setBusy] = useState<Busy>(null);
  const makeButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const id = `share-icon-${project.id}`;
  const going = project.status === "running" || project.status === "queued";
  const lastAsk = project.messages.findLast((m) => m.role === "user");
  const making = going && lastAsk?.text.trim() === NEW_ICON_MESSAGE;
  const src = project.icon ? gameIconUrl(project.icon) : project.buildId && project.poster ? posterUrl(project.buildId) : null;

  const run = async (kind: Exclude<Busy, null>, work: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const make = () =>
    run("make", async () => {
      onChange(await api.send(project.id, { text: NEW_ICON_MESSAGE, model: MODEL, effort: EFFORT }));
      void refreshMe();
    });
  const upload = async (file: File | undefined) => {
    if (!file) return;
    const problem = await iconFileProblem(file);
    if (problem) return setError(problem);
    await run("upload", async () => onChange({ ...project, ...(await api.icon.set(project.id, file)) }));
  };
  const remove = () =>
    run("remove", async () => {
      onChange({ ...project, ...(await api.icon.remove(project.id)) });
      // Remove goes away once pressed: the keyboard moves to New icon, not to the page (Description's Use the AI's does too).
      requestAnimationFrame(() => makeButton.current?.focus());
    });

  const note = making ? t.making : project.ownIcon ? t.own : project.icon ? t.ai : src ? t.none : t.nothing;
  return (
    <div className="share__line share__icon" aria-busy={busy !== null || undefined}>
      <div className="share__head">
        <div>
          <b id={`${id}-title`}>{t.title}</b>
          <span>{t.where}</span>
        </div>
      </div>
      <div className="share__iconrow">
        <IconTile src={src} size={72} label={t.alt}>
          <GameController size={30} weight="fill" />
        </IconTile>
        <p className="share__note" id={`${id}-note`} role="status">
          {note}
        </p>
      </div>
      <div className="share__actions" role="group" aria-labelledby={`${id}-title`}>
        <Button ref={makeButton} look="quiet" size="small" disabled={going || (busy !== null && busy !== "make")} busy={busy === "make"} busyLabel={t.starting} onClick={() => void make()} aria-describedby={`${id}-cost`}>
          {t.make}
        </Button>
        <FileButton accept={ICON_ACCEPT} disabled={busy !== null && busy !== "upload"} busy={busy === "upload"} onFile={(f) => void upload(f)}>
          {busy === "upload" ? t.uploading : t.upload}
        </FileButton>
        {project.ownIcon && (
          <Button look="quiet" size="small" disabled={busy !== null && busy !== "remove"} busy={busy === "remove"} busyLabel={t.removing} onClick={() => void remove()}>
            {t.remove}
          </Button>
        )}
      </div>
      <p className="share__note" id={`${id}-cost`}>
        {going && !making ? t.waiting : t.cost(estimate ? estimateWord(estimate.typical) : null)}
      </p>
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  );
}
