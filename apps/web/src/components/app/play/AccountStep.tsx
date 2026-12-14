"use client";

import type { PlayProgress } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { useSwapFocus } from "@/components/app/useSwapFocus";
import { play } from "@/content/play";

type Account = PlayProgress["account"];
type Made = "before" | "after" | "unsure";
const madeOf = (a: Account): Made => (a.madeAfterRule === true ? "after" : a.madeAfterRule === false ? "before" : "unsure");

/** Step 1: which account, the sign-up checks, trader status, and the 12 testers / 14 days rule with what to do. */
export function AccountStep({ account, onChange }: { account: Account; onChange: (a: Partial<Account>) => void }) {
  const t = play.account;
  const { arm, land } = useSwapFocus();
  const personal = account.kind !== "organization";
  const made = madeOf(account);
  const rule = personal && made !== "before";
  return (
    <>
      <Segmented
        name="play-kind"
        legend={t.kind.legend}
        legendLook="label"
        value={account.kind}
        onChange={(kind) => onChange({ kind })}
        options={t.kind.options.map((o) => ({ value: o.id, label: o.label }))}
        className="playwiz__choice"
      >
        <p className="acct__note" aria-live="polite">
          {account.kind ? t.kind[account.kind] : t.kind.none}
        </p>
      </Segmented>

      {personal && (
        <Segmented
          name="play-made"
          legend={t.made.legend}
          legendLook="label"
          value={made}
          onChange={(m) => onChange({ madeAfterRule: m === "after" ? true : m === "before" ? false : null })}
          options={t.made.options.map((o) => ({ value: o.id, label: o.label }))}
          className="playwiz__choice"
        >
          {made === "before" && (
            <p className="acct__note" aria-live="polite">
              {t.made.before}
            </p>
          )}
        </Segmented>
      )}

      {rule && (
        <Panel className="playwiz__box" role="group" aria-labelledby="play-rule">
          <h3 id="play-rule" className="playwiz__h3">
            {t.rule.title}
          </h3>
          <p className="playwiz__text">{t.rule.text}</p>
          <p className="playwiz__text">{t.rule.engaged}</p>
          <ol className="playwiz__list">
            {t.rule.todo.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
          <p className="field-hint">{t.rule.kit}</p>
        </Panel>
      )}

      <section className="playwiz__part" aria-labelledby="play-signup">
        <h3 id="play-signup" className="playwiz__h3">
          {t.signUp.title}
        </h3>
        <ul className="playwiz__list">
          {t.signUp.items.map((line) => (
            <li key={line}>{line}</li>
          ))}
          {account.kind !== "organization" && <li>{t.signUp.personal}</li>}
          {account.kind !== "personal" && <li>{t.signUp.organization}</li>}
        </ul>
        <p className="field-hint">{t.signUp.shown}</p>
        <ButtonLink href={t.signUp.href} newTab look="quiet" size="small">
          {t.signUp.link}
        </ButtonLink>
      </section>

      <section className="playwiz__part" aria-labelledby="play-trader">
        <h3 id="play-trader" className="playwiz__h3">
          {t.trader.title}
        </h3>
        <p className="playwiz__text">{t.trader.text}</p>
        <p className="playwiz__text">
          {t.trader.noAdvice}{" "}
          <TextLink href={t.trader.href} newTab>
            {t.trader.link}
          </TextLink>
        </p>
      </section>

      <div className="playwiz__part playwiz__mark">
        {account.ready ? (
          <>
            <Callout mark="check">{play.done.marked}</Callout>
            <p className="field-hint">{t.ready}</p>
            <TextButton look="standalone" ref={land} onClick={() => {
              arm();
              onChange({ ready: false });
            }}>
              {play.done.undo}
            </TextButton>
          </>
        ) : (
          <>
            <p className="playwiz__text" id="play-ready">
              {t.ready}
            </p>
            <Button aria-describedby="play-ready" ref={land} onClick={() => {
              arm();
              onChange({ ready: true });
            }}>
              {play.done.mark}
            </Button>
          </>
        )}
      </div>
    </>
  );
}
