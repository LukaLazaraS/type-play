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
 * card still opens the wizard, just without the count. `before`: on the Android setup screen (tester r1 m7: no way to the
 * guide before setup), nothing saved yet, so no fetch: 0 of 7, the account first (it takes Google days).
 */
export function PlayEntry({ projectId, stamp, before }: { projectId: string; stamp: string; before?: boolean }) {
  const t = play.entry;
  const [state, setState] = useState<PlayState | null>(null);
  useEffect(() => {
    if (before) return;
    let live = true;
    api.play.state(projectId).then(
      (s) => live && setState(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, stamp, before]);

  const done = state ? state.steps.filter((s) => s.status === "done").length : 0;
  const attention = state ? state.steps.filter((s) => s.status === "attention").length : 0;
  const next = before ? "account" : (state?.steps.find((s) => s.status !== "done")?.id ?? null);
  const href = `/games/${projectId}/android/play${next ? `?step=${next}` : ""}`;
  return (
    <Card title={t.title} titleId="droid-play" className="droid__play">
      <p className="acct__note">{t.lead}</p>
      {(state || before) && (
        <div className="playentry">
          <p className="figures playentry__count">{t.count(done)}</p>
          <p className="playentry__next">{next ? t.next(play.steps[next].title) : t.allDone}</p>
          {attention > 0 && <p className="field-hint">{t.attention(attention)}</p>}
          {before && <p className="field-hint">{t.before}</p>}
        </div>
      )}
      <ButtonLink href={href} look="quiet">
        {state && done > 0 ? t.open : t.start}
      </ButtonLink>
    </Card>
  );
}
