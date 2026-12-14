"use client";

import type { AppStoreProgress } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { useSwapFocus } from "@/components/app/useSwapFocus";
import { appstore } from "@/content/appstore";

type Account = AppStoreProgress["account"];

/** Step 1: individual or organization in plain words, the sign-up, the Account Holder's one-time API access request,
 * the agreements, and "I have an active account". */
export function AccountStep({ account, onChange }: { account: Account; onChange: (a: Partial<Account>) => void }) {
  const t = appstore.account;
  const { arm, land } = useSwapFocus();
  return (
    <>
      <Segmented
        name="asc-kind"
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

      <section className="playwiz__part" aria-labelledby="asc-signup">
        <h3 id="asc-signup" className="playwiz__h3">
          {t.signUp.title}
        </h3>
        <ul className="playwiz__list">
          {t.signUp.items.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <ButtonLink href={t.signUp.href} newTab look="quiet" size="small">
          {t.signUp.link}
        </ButtonLink>
      </section>

      <Panel className="playwiz__box" role="group" aria-labelledby="asc-api">
        <h3 id="asc-api" className="playwiz__h3">
          {t.api.title}
        </h3>
        <p className="playwiz__text">{t.api.text}</p>
        <ol className="playwiz__list">
          {t.api.steps.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <p className="field-hint">{t.api.review}</p>
        <TextLink href={appstore.ascAccessHref} newTab standalone>
          {t.api.link}
        </TextLink>
      </Panel>

      <section className="playwiz__part" aria-labelledby="asc-agreements">
        <h3 id="asc-agreements" className="playwiz__h3">
          {t.agreements.title}
        </h3>
        <p className="playwiz__text">{t.agreements.text}</p>
      </section>

      <div className="playwiz__part playwiz__mark">
        {account.ready ? (
          <>
            <Callout mark="check">{appstore.done.marked}</Callout>
            <p className="field-hint">{t.ready}</p>
            {!account.kind && <ErrorLine alert={false}>{t.pickKind}</ErrorLine>}
            <TextButton look="standalone" ref={land} onClick={() => {
              arm();
              onChange({ ready: false });
            }}>
              {appstore.done.undo}
            </TextButton>
          </>
        ) : (
          <>
            <p className="playwiz__text" id="asc-ready">
              {t.ready}
            </p>
            {!account.kind && <p className="field-hint">{t.pickKind}</p>}
            <Button aria-describedby="asc-ready" ref={land} onClick={() => {
              arm();
              onChange({ ready: true });
            }}>
              {appstore.done.mark}
            </Button>
          </>
        )}
      </div>
    </>
  );
}
