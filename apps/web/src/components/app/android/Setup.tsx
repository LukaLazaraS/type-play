"use client";

import { useState } from "react";
import type { AndroidState, Project } from "@typeplay/shared";
import { Card } from "@/components/ui/Card";
import { android } from "@/content/android";
import { api } from "@/lib/api";
import { IdentityForm, type Identity } from "./IdentityForm";

/** The first visit: the app's name, package name and icon, then "Set up Android" makes the key and the hub appears.
 * `bare`: the form alone, for a card that has its own heading (the Play wizard's key step). */
export function Setup({ project, onDone, bare }: { project: Project; onDone: (state: AndroidState, notice: string | null, iconPreview: string | null) => void; bare?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setup = async (v: Identity) => {
    setBusy(true);
    setError(null);
    try {
      let state = await api.android.setup(project.id, { appName: v.appName, packageName: v.packageName });
      let notice: string | null = null;
      if (v.iconPng) {
        // Set up either way: an icon that is refused can be uploaded again from the identity card.
        try {
          state = await api.android.update(project.id, { iconPng: v.iconPng });
        } catch (e) {
          notice = e instanceof Error ? e.message : String(e);
        }
      }
      onDone(state, notice, state.app?.hasIcon ? (v.iconPreview ?? null) : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const form = <IdentityForm project={project} app={null} busy={busy} error={error} submitLabel={android.setup.go} busyLabel={android.setup.busy} onSubmit={(v) => void setup(v)} />;
  if (bare) return form;
  return (
    <Card className="droid__setup" aria-labelledby="droid-setup">
      <h2 id="droid-setup" className="title droid__h2">
        {android.setup.title}
      </h2>
      <p className="acct__note">{android.setup.lead}</p>
      <p className="acct__note">{android.formats.line}</p>
      {form}
    </Card>
  );
}
