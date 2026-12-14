"use client";

import { useState } from "react";
import type { IosAccountState } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { FileButton } from "@/components/ui/FileButton";
import { TextButton } from "@/components/ui/TextButton";
import { appstore, issuerOk, keyIdOk, P8_MAX, p8Ok } from "@/content/appstore";
import { api, ApiFailure } from "@/lib/api";
import { SavedSecret } from "./SavedSecret";

/** A refused save: its sentence, and whether it is the agreement (the Account Holder's step in Business). */
type Refusal = { text: string; agreement: boolean };
const refusalOf = (e: unknown): Refusal => ({ text: e instanceof Error ? e.message : String(e), agreement: e instanceof ApiFailure && e.code === "ios_agreement" });

/**
 * Step 2: Apple's exact clicks for a team key with Admin access and why, then the Issuer ID, the Key ID and the .p8
 * (read here, sent once in the PUT body, never kept in the page after it: the field clears, nothing in storage), checked
 * by the API with Apple before it is saved. Once saved: only the Key ID's end, the check, and the team.
 */
export function KeyStep({ account, now, onAccount }: { account: IosAccountState; now: number; onAccount: (a: IosAccountState) => void }) {
  const t = appstore.key;
  const saved = account.ascKey;
  const [replacing, setReplacing] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  const form = !saved || replacing;
  // Once a key is saved, the how-to folds behind a link below the saved panel (at 320px and 200% text it was ~4 screens
  // above it); without one, or while replacing it, it leads the step.
  const folded = !!saved && !replacing;
  const [howOpen, setHowOpen] = useState(false);
  const how = (
    <>
      <section className="playwiz__part" aria-labelledby="asc-how">
        <h3 id="asc-how" className="playwiz__h3">
          {t.howTitle}
        </h3>
        <ol className="playwiz__list">
          {t.how.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <ButtonLink href={appstore.ascAccessHref} newTab look="quiet" size="small">
          {appstore.openAsc}
        </ButtonLink>
      </section>

      <section className="playwiz__part" aria-labelledby="asc-why">
        <h3 id="asc-why" className="playwiz__h3">
          {t.whyTitle}
        </h3>
        <ul className="playwiz__list">
          {t.why.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </>
  );
  return (
    <>
      {!folded && how}

      {saved && !replacing && (
        <SavedSecret
          id="asc-key"
          saved={t.saved(saved.endsIn)}
          check={saved.check}
          now={now}
          extra={
            <>
              {saved.teamId && <p className="figures playwiz__meta">{t.team(saved.teamId)}</p>}
              {saved.canProvision === false && <Callout>{t.noProvision}</Callout>}
            </>
          }
          words={{ ...t, checking: appstore.checking }}
          onCheck={async () => onAccount(await api.ios.checkKey())}
          onReplace={() => setReplacing(true)}
          onForget={async () => {
            onAccount(await api.ios.forgetKey());
            setForgotten(true);
          }}
        />
      )}
      {forgotten && !saved && <Callout>{t.forgotten}</Callout>}

      {form && (
        <KeyForm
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
          <TextButton look="standalone" aria-expanded={howOpen} aria-controls="asc-how-more" onClick={() => setHowOpen((v) => !v)}>
            {t.howShow}
          </TextButton>
          {howOpen && (
            <div id="asc-how-more" className="playwiz__fold">
              {how}
            </div>
          )}
        </>
      )}
      <p className="field-hint">{t.secret}</p>
    </>
  );
}

/** The three values and Check and save. The .p8's text lives only in this form's state until the PUT; it is gone after. */
function KeyForm({ onSaved, onCancel }: { onSaved: (a: IosAccountState) => void; onCancel?: () => void }) {
  const t = appstore.key;
  const [issuer, setIssuer] = useState("");
  const [keyId, setKeyId] = useState("");
  const [p8, setP8] = useState<{ name: string; text: string } | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [touched, setTouched] = useState({ issuer: false, keyId: false });
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [missing, setMissing] = useState(false);

  const issuerBad = touched.issuer && !!issuer.trim() && !issuerOk(issuer.trim());
  const keyIdBad = touched.keyId && !!keyId.trim() && !keyIdOk(keyId.trim());

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setFileProblem(null);
    setP8(null);
    if (file.size > P8_MAX) return setFileProblem(t.file.big);
    const text = await file.text();
    if (!p8Ok(text)) return setFileProblem(t.file.bad);
    setP8({ name: file.name, text });
    // Apple names the file after its key: AuthKey_<Key ID>.p8, so the Key ID can be filled from it.
    const fromName = /^AuthKey_([A-Z0-9]{10})\.p8$/.exec(file.name)?.[1];
    if (fromName && !keyId.trim()) setKeyId(fromName);
  };
  const save = async () => {
    const i = issuer.trim();
    const k = keyId.trim();
    setTouched({ issuer: true, keyId: true });
    if (!issuerOk(i) || !keyIdOk(k) || !p8) return setMissing(true);
    setMissing(false);
    setBusy(true);
    setRefusal(null);
    try {
      const a = await api.ios.saveKey({ issuerId: i, keyId: k, p8: p8.text });
      // Saved: nothing of the key stays in the page.
      setIssuer("");
      setKeyId("");
      setP8(null);
      onSaved(a);
    } catch (e) {
      setRefusal(refusalOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="playwiz__part" aria-labelledby="asc-form">
      <h3 id="asc-form" className="playwiz__h3">
        {onCancel ? t.replace : t.formTitle}
      </h3>
      <div className="ident__field playwiz__wide">
        <TextField
          id="asc-issuer"
          label={t.issuer.label}
          hint={t.issuer.hint}
          error={issuerBad ? t.issuer.bad : null}
          value={issuer}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          maxLength={36}
          onChange={(e) => setIssuer(e.target.value)}
          onBlur={() => setTouched((x) => ({ ...x, issuer: true }))}
        />
      </div>
      <div className="ident__field playwiz__number">
        <TextField
          id="asc-keyid"
          label={t.keyId.label}
          hint={t.keyId.hint}
          error={keyIdBad ? t.keyId.bad : null}
          value={keyId}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="characters"
          autoCorrect="off"
          maxLength={10}
          onChange={(e) => setKeyId(e.target.value.toUpperCase())}
          onBlur={() => setTouched((x) => ({ ...x, keyId: true }))}
        />
      </div>
      <div className="playwiz__iconup">
        <p className="field-label">{t.file.label}</p>
        <p id="asc-p8-name" className="field-hint" role="status">
          {p8 ? t.file.picked(p8.name) : t.file.hint}
        </p>
        <FileButton accept=".p8,application/pkcs8,application/x-pem-file,text/plain" onFile={(f) => void pick(f)}>
          {p8 ? t.file.another : t.file.pick}
        </FileButton>
        {fileProblem && <ErrorLine>{fileProblem}</ErrorLine>}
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
      {missing && <ErrorLine>{t.needAll}</ErrorLine>}
      {refusal && (
        <>
          <ErrorLine>{refusal.text}</ErrorLine>
          {refusal.agreement && (
            <>
              <p className="field-hint">{t.agreement}</p>
              <ButtonLink href={appstore.ascBusinessHref} newTab look="quiet" size="small">
                {t.openBusiness}
              </ButtonLink>
            </>
          )}
        </>
      )}
    </section>
  );
}
