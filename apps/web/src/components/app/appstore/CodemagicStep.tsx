"use client";

import { useState } from "react";
import type { IosAccountState } from "@typeplay/shared";
import { withAddresses } from "@/components/ui/Address";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { FileButton } from "@/components/ui/FileButton";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { appstore, PEM_MAX, pemOk } from "@/content/appstore";
import { api } from "@/lib/api";
import { SavedSecret } from "./SavedSecret";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DAY = 86_400_000;
const shownDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Step 3: Codemagic's exact clicks, its minutes in plain numbers, what TypePlay puts in the account, the token (sent once,
 * cleared after) with the API's check; then the certificate the builds sign with: TypePlay's one per team, or the owner's
 * own at Apple's limit.
 */
export function CodemagicStep({ account, now, onAccount }: { account: IosAccountState; now: number; onAccount: (a: IosAccountState) => void }) {
  const t = appstore.codemagic;
  const saved = account.codemagic;
  const [replacing, setReplacing] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  // Once a token is saved, the how-to and the minutes fold behind a link below the saved panel (KeyStep's rule).
  const folded = !!saved && !replacing;
  const [howOpen, setHowOpen] = useState(false);
  const how = (
    <>
      <section className="playwiz__part" aria-labelledby="cm-how">
        <h3 id="cm-how" className="playwiz__h3">
          {t.howTitle}
        </h3>
        <ol className="playwiz__list">
          {t.how.map((line) => (
            <li key={line}>{withAddresses(line)}</li>
          ))}
        </ol>
        <ButtonLink href={t.signUpHref} newTab look="quiet" size="small">
          {t.signUp}
        </ButtonLink>
      </section>

      <section className="playwiz__part" aria-labelledby="cm-minutes">
        <h3 id="cm-minutes" className="playwiz__h3">
          {t.minutesTitle}
        </h3>
        <ul className="playwiz__list">
          {t.minutes.map((line) => (
            <li key={line}>{withAddresses(line)}</li>
          ))}
        </ul>
        <h4 className="playwiz__h4">{t.whatTitle}</h4>
        <p className="playwiz__text">{t.what}</p>
      </section>
    </>
  );
  return (
    <>
      {!folded && how}

      {saved && !replacing && (
        <SavedSecret
          id="cm-token"
          saved={t.saved(saved.endsIn)}
          check={saved.check}
          now={now}
          extra={<p className="field-hint">{saved.appReady ? t.builderReady : t.builderWaits}</p>}
          words={{ ...t, checked: appstore.key.checked, checking: appstore.checking }}
          onCheck={async () => onAccount(await api.ios.checkCodemagic())}
          onReplace={() => setReplacing(true)}
          onForget={async () => {
            onAccount(await api.ios.forgetCodemagic());
            setForgotten(true);
          }}
        />
      )}
      {forgotten && !saved && <Callout>{t.forgotten}</Callout>}
      {(!saved || replacing) && (
        <TokenForm
          onSaved={(a) => {
            setReplacing(false);
            setForgotten(false);
            onAccount(a);
          }}
          onCancel={saved ? () => setReplacing(false) : undefined}
        />
      )}
      {folded && (
        <>
          <TextButton look="standalone" aria-expanded={howOpen} aria-controls="cm-how-more" onClick={() => setHowOpen((v) => !v)}>
            {t.howShow}
          </TextButton>
          {howOpen && (
            <div id="cm-how-more" className="playwiz__fold">
              {how}
            </div>
          )}
        </>
      )}

      <Certificate account={account} now={now} onAccount={onAccount} />
    </>
  );
}

function TokenForm({ onSaved, onCancel }: { onSaved: (a: IosAccountState) => void; onCancel?: () => void }) {
  const t = appstore.codemagic;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const v = token.trim();
    // A Codemagic token is one long word: no spaces, at least a couple of dozen characters.
    if (v.length < 20 || /\s/.test(v)) return setError(t.token.bad);
    setBusy(true);
    setError(null);
    try {
      const a = await api.ios.saveCodemagic({ token: v });
      setToken("");
      onSaved(a);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="playwiz__part" aria-labelledby="cm-form">
      <h3 id="cm-form" className="playwiz__h3">
        {onCancel ? t.replace : t.formTitle}
      </h3>
      <div className="ident__field playwiz__wide">
        <TextField
          id="cm-token-field"
          label={t.token.label}
          hint={t.token.hint}
          error={error}
          value={token}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          maxLength={400}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void save()}
        />
      </div>
      <div className="playwiz__action">
        <Button busy={busy} busyLabel={t.saving} onClick={() => void save()}>
          {t.save}
        </Button>
        {onCancel && (
          <TextButton look="standalone" onClick={onCancel}>
            {t.cancelReplace}
          </TextButton>
        )}
      </div>
    </section>
  );
}

/** How the builds are signed: TypePlay's one certificate per team (the count against Apple's limit), or the owner's own. */
function Certificate({ account, now, onAccount }: { account: IosAccountState; now: number; onAccount: (a: IosAccountState) => void }) {
  const t = appstore.certificate;
  const c = account.certificate;
  const [open, setOpen] = useState(false);
  const [pem, setPem] = useState<{ name: string; text: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "ours" | null>(null);
  const full = !!c && c.source === "ours" && !c.expiresAt && c.teamCount !== null && c.teamCount >= c.teamMax;
  const days = c?.expiresAt ? Math.ceil((Date.parse(c.expiresAt) - now) / DAY) : null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setPem(null);
    if (file.size > PEM_MAX) return setProblem(t.big);
    const text = await file.text();
    if (!pemOk(text)) return setProblem(t.bad);
    setPem({ name: file.name, text });
  };
  const run = async (what: "save" | "ours", go: () => Promise<IosAccountState>) => {
    setBusy(what);
    setProblem(null);
    try {
      onAccount(await go());
      setPem(null);
      setOpen(false);
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="playwiz__part" aria-labelledby="cert-title">
      <h3 id="cert-title" className="playwiz__h3">
        {t.title}
      </h3>
      {!account.ascKey ? (
        <p className="playwiz__text">{t.noKey}</p>
      ) : c?.source === "own" ? (
        <>
          <p className="playwiz__text">{t.own}</p>
          {c.expiresAt && <p className="figures playwiz__meta">{t.until(shownDate.format(new Date(c.expiresAt)))}</p>}
          {days !== null && days <= 30 && <Callout>{t.soon(days)}</Callout>}
          <Button look="quiet" size="small" busy={busy === "ours"} busyLabel={t.saving} onClick={() => void run("ours", () => api.ios.forgetCertificate())}>
            {t.useOurs}
          </Button>
        </>
      ) : (
        <>
          <p className="playwiz__text">{t.ours}</p>
          {c && c.teamCount !== null && <p className="figures playwiz__meta">{t.count(c.teamCount, c.teamMax)}</p>}
          {c?.expiresAt && <p className="figures playwiz__meta">{t.until(shownDate.format(new Date(c.expiresAt)))}</p>}
          {days !== null && days <= 30 && <Callout>{t.soon(days)}</Callout>}
          {full && (
            <>
              <Callout>{t.full(c.teamMax)}</Callout>
              <TextLink href={t.revokeHref} newTab standalone>
                {t.revoke}
              </TextLink>
              <p className="field-hint">{t.revokeNote}</p>
            </>
          )}
        </>
      )}
      {account.ascKey && c?.source !== "own" && (
        <>
          {!full && (
            <TextButton look="standalone" aria-expanded={open} aria-controls="cert-own" onClick={() => setOpen((v) => !v)}>
              {t.useOwn}
            </TextButton>
          )}
          {(open || full) && (
            <div id="cert-own" className="playwiz__iconup">
              <p className="playwiz__text">{t.ownLead}</p>
              <p className="field-hint" role="status">
                {pem ? t.picked(pem.name) : ""}
              </p>
              <FileButton accept=".pem,.key,application/x-pem-file,text/plain" onFile={(f) => void pick(f)}>
                {t.pick}
              </FileButton>
              {pem && (
                <Button busy={busy === "save"} busyLabel={t.saving} onClick={() => void run("save", () => api.ios.saveCertificate({ privateKeyPem: pem.text }))}>
                  {t.save}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {problem && <ErrorLine>{problem}</ErrorLine>}
    </section>
  );
}
