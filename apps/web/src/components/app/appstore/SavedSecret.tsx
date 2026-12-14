"use client";

import { useState, type ReactNode } from "react";
import type { IosCheck } from "@typeplay/shared";
import { withAddresses } from "@/components/ui/Address";
import { Ask } from "@/components/ui/Ask";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CheckLines } from "@/components/ui/CheckLines";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Panel } from "@/components/ui/Panel";
import { TextButton } from "@/components/ui/TextButton";
import { appstore } from "@/content/appstore";
import { ago } from "@/lib/format";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A saved key or token as the site may see it (steps 2 and 3): "Saved. … ends in 4957.", the last check in one sentence
 * (a tick, or the hot dot) and when, extra lines, then Check again, Use another, and Forget it here (asked first). The
 * secret itself never comes back from the API, so there is nothing more to show.
 */
export function SavedSecret({
  id,
  saved,
  check,
  now,
  extra,
  words,
  onCheck,
  onReplace,
  onForget,
}: {
  id: string;
  saved: string;
  check: IosCheck | null;
  now: number;
  extra?: ReactNode;
  words: { checkAgain: string; replace: string; forget: string; forgetAsk: string; forgetYes: string; forgetNo: string; checked: (ago: string) => string; checking: string };
  onCheck: () => Promise<void>;
  onReplace: () => void;
  onForget: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<"check" | "forget" | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (what: "check" | "forget", go: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await go();
      setAsking(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel className="playwiz__box" role="group" aria-labelledby={`${id}-saved`}>
      <Callout id={`${id}-saved`} mark={check?.ok === false ? "dot" : "check"}>
        {saved}
      </Callout>
      {check && (
        <>
          <CheckLines lines={[{ id: "check", status: check.ok ? "ok" : "fail", text: withAddresses(check.text) }]} />
          <p className="figures playwiz__meta">{words.checked(ago(check.at, now))}</p>
        </>
      )}
      {extra}
      {asking ? (
        <Ask
          text={words.forgetAsk}
          actions={
            <>
              <Button look="ink" size="small" busy={busy === "forget"} busyLabel={appstore.forgetting} onClick={() => void run("forget", onForget)}>
                {words.forgetYes}
              </Button>
              <Button look="quiet" size="small" disabled={busy === "forget"} onClick={() => setAsking(false)}>
                {words.forgetNo}
              </Button>
            </>
          }
        />
      ) : (
        <div className="playwiz__action">
          <Button look="quiet" size="small" busy={busy === "check"} busyLabel={words.checking} onClick={() => void run("check", onCheck)}>
            {words.checkAgain}
          </Button>
          <TextButton look="standalone" onClick={onReplace}>
            {words.replace}
          </TextButton>
          <TextButton look="standalone" onClick={() => setAsking(true)}>
            {words.forget}
          </TextButton>
        </div>
      )}
      {error && <ErrorLine>{error}</ErrorLine>}
    </Panel>
  );
}
