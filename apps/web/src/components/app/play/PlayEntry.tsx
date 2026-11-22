"use client";

import { useEffect, useState } from "react";
import type { PlayState } from "@typeplay/shared";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card } from "@/components/ui/Card";
import { play } from "@/content/play";
import { api } from "@/lib/api";

/**
 * The Android page's way into the Google Play wizard (decision 1 of the job; it replaced the static "Putting it on Google
 * Play" checklist, whose words now live in the wizard's steps): how many of the seven steps are done, the next one, and
 * Open, which lands on it. `stamp` changes when a build ends, so the count follows. Without an answer from the API the
 * card still opens the wizard, just without the count.
 */
export function PlayEntry({ projectId, stamp }: { projectId: string; stamp: string }) {
  const t = play.entry;
  const [state, setState] = useState<PlayState | null>(null);
  useEffect(() => {
    let live = true;
    api.play.state(projectId).then(
      (s) => live && setState(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, stamp]);

  const done = state ? state.steps.filter((s) => s.status === "done").length : 0;
  const attention = state ? state.steps.filter((s) => s.status === "attention").length : 0;
  const next = state?.steps.find((s) => s.status !== "done")?.id ?? null;
  const href = `/games/${projectId}/android/play${next ? `?step=${next}` : ""}`;
  return (
    <Card title={t.title} titleId="droid-play" className="droid__play">
      <p className="acct__note">{t.lead}</p>
      {state && (
        <div className="playentry">
          <p className="figures playentry__count">{t.count(done)}</p>
          <p className="playentry__next">{next ? t.next(play.steps[next].title) : t.allDone}</p>
          {attention > 0 && <p className="field-hint">{t.attention(attention)}</p>}
        </div>
      )}
      <ButtonLink href={href} look="quiet">
        {state && done > 0 ? t.open : t.start}
      </ButtonLink>
    </Card>
  );
}
