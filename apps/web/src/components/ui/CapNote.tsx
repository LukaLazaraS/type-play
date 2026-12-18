import type { CapWarning } from "@/lib/capWarning";
import { Callout } from "./Callout";
import { cx } from "./cx";
import { TextLink } from "./TextLink";

/**
 * What a message may use past a limit, said before it runs (2026-12-18, lib/capWarning.ts), next to Build on /create and
 * Send in a game's chat. Two looks for two weights: past the account's credits a build can stop with nothing kept and
 * still be charged, so that one is a Callout with the hot dot ("month"); past Free's 5 a day it only finishes on the
 * month's credits, so that one is a quiet muted line ("day"). Neither blocks: Build and Send stay as the plan allows.
 */
export function CapNote({ cap, id, className }: { cap: CapWarning; id: string; className?: string }) {
  const words = (
    <>
      {cap.text}
      {cap.link && (
        <>
          {" "}
          <TextLink href={cap.link.href}>{cap.link.label}</TextLink>
        </>
      )}
    </>
  );
  return cap.kind === "month" ? (
    <Callout id={id} className={cx("cap-note", className)} data-cap-warning="month">
      {words}
    </Callout>
  ) : (
    <p id={id} className={cx("cap-note", "cap-note--quiet", className)} data-cap-warning="day">
      {words}
    </p>
  );
}
