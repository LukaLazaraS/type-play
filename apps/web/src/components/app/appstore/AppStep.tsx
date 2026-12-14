"use client";

import { useState } from "react";
import type { AppStoreState, AppStoreStepId, IosState } from "@typeplay/shared";
import { Address, withAddresses } from "@/components/ui/Address";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Checkbox } from "@/components/ui/Checkbox";
import { CopyButton } from "@/components/ui/CopyButton";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { TextButton } from "@/components/ui/TextButton";
import { APP_NAME_MAX, appstore, bundleIdProblem, stepN } from "@/content/appstore";
import { api, ApiFailure } from "@/lib/api";
import { Paste } from "./Paste";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Step 4: the name on the iPhone and the bundle ID (Copy; "use my own" until the first upload, then only as a new app),
 * Register it at Apple with the owner's key, then the one hand step with every value to copy, and "I made it", which
 * finds the app in App Store Connect by its bundle ID.
 */
export function AppStep({ state, projectId, onIos, go }: { state: AppStoreState; projectId: string; onIos: (s: IosState) => void; go: (step: AppStoreStepId) => void }) {
  const t = appstore.app;
  const app = state.app;
  const keyOk = !!state.account.ascKey?.check?.ok;
  const listingName = state.progress.listing.name ?? state.draft.name;
  const sku = `typeplay-${projectId}`;

  return (
    <>
      <NameField projectId={projectId} saved={app.appName} onIos={onIos} />

      <dl className="playwiz__facts">
        <div>
          <dt>{t.bundle.label}</dt>
          <dd>
            <span className="figures playwiz__package">
              <Address value={app.bundleId} />
            </span>
            <CopyButton value={app.bundleId} what={appstore.copyWhat(t.values.bundle)} />
            <span className="field-hint">{t.bundle.what}</span>
            <span className="field-hint">{t.bundle.lock}</span>
          </dd>
        </div>
      </dl>
      <OwnBundle projectId={projectId} locked={app.bundleLocked} onIos={onIos} />

      <section className="playwiz__part" aria-labelledby="app-register">
        <h3 id="app-register" className="playwiz__h3">
          {t.registerTitle}
        </h3>
        {app.bundleRegistered ? (
          <Callout mark="check">{t.registered}</Callout>
        ) : (
          <>
            <p className="playwiz__text">{t.registerText}</p>
            <Register projectId={projectId} keyOk={keyOk} onIos={onIos} go={go} />
          </>
        )}
      </section>

      <section className="playwiz__part" aria-labelledby="app-record">
        <h3 id="app-record" className="playwiz__h3">
          {t.recordTitle}
        </h3>
        {app.appRecord ? (
          <Callout mark="check">{withAddresses(t.found(app.appRecord.name))}</Callout>
        ) : (
          <>
            <p className="playwiz__text">{t.recordWhy}</p>
            <ol className="playwiz__list">
              {t.recordSteps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <ButtonLink href={appstore.ascAppsHref} newTab look="quiet" size="small">
              {appstore.openAsc}
            </ButtonLink>
            <Paste label={t.values.name} value={listingName} />
            <Paste label={t.values.language} value={t.language} />
            <Paste
              label={t.values.bundle}
              value={app.bundleId}
              shown={
                <span className="figures">
                  <Address value={app.bundleId} />
                </span>
              }
            />
            <Paste
              label={t.values.sku}
              value={sku}
              shown={
                <span className="figures">
                  <Address value={sku} />
                </span>
              }
            />
            <p className="field-hint">{t.nameTaken}</p>
            <TextButton look="standalone" onClick={() => go("listing")}>
              {t.changeName}
            </TextButton>
            <p className="field-hint">{t.agreementFirst}</p>
            {app.bundleRegistered ? <Find projectId={projectId} onIos={onIos} /> : <p className="field-hint">{t.notRegistered}</p>}
          </>
        )}
      </section>
    </>
  );
}

/** The name under the icon, saved when the field is left (PATCH …/ios). */
function NameField({ projectId, saved, onIos }: { projectId: string; saved: string; onIos: (s: IosState) => void }) {
  const t = appstore.app;
  const [name, setName] = useState(saved);
  const [seen, setSeen] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (saved !== seen) {
    setSeen(saved);
    setName(saved);
  }
  const commit = async () => {
    const v = name.trim();
    if (v === saved) return;
    if (!v) {
      setName(saved);
      return;
    }
    setError(null);
    try {
      onIos(await api.ios.update(projectId, { appName: v }));
      setDone(true);
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <div className="ident__field playwiz__mid">
      <TextField
        id="app-name"
        label={t.name.label}
        hint={done ? t.savedName : t.name.hint}
        error={error}
        value={name}
        maxLength={APP_NAME_MAX}
        autoComplete="off"
        count={{ from: 0, max: APP_NAME_MAX, full: appstore.listing.name.full }}
        onChange={(e) => {
          setName(e.target.value);
          setDone(false);
        }}
        onBlur={() => void commit()}
        onKeyDown={(e) => e.key === "Enter" && void commit()}
      />
    </div>
  );
}

/** "Use my own bundle ID": the field with Apple's rule; after the first upload only as a new app (confirmBundleChange). */
function OwnBundle({ projectId, locked, onIos }: { projectId: string; locked: boolean; onIos: (s: IosState) => void }) {
  const t = appstore.app;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const v = value.trim();
    const problem = bundleIdProblem(v);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      onIos(await api.ios.update(projectId, locked ? { bundleId: v, confirmBundleChange: true } : { bundleId: v }));
      setOpen(false);
      setValue("");
      setConfirm(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TextButton look="standalone" aria-expanded={open} aria-controls="app-own" onClick={() => setOpen((v) => !v)}>
        {open ? t.ownCancel : t.own}
      </TextButton>
      {open && (
        <div id="app-own" className="playwiz__part">
          <div className="ident__field playwiz__wide">
            <TextField
              id="app-bundle"
              label={t.bundle.label}
              hint={t.ownHint}
              error={error}
              value={value}
              maxLength={155}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              inputMode="url"
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && (!locked || confirm) && void save()}
            />
          </div>
          {locked && (
            <Checkbox checked={confirm} onChange={setConfirm} wholeNote note={t.bundle.lock}>
              {t.newApp}
            </Checkbox>
          )}
          <Button look="quiet" size="small" disabled={locked && !confirm} busy={busy} busyLabel={t.saving} onClick={() => void save()}>
            {t.save}
          </Button>
        </div>
      )}
    </>
  );
}

function Register({ projectId, keyOk, onIos, go }: { projectId: string; keyOk: boolean; onIos: (s: IosState) => void; go: (step: AppStoreStepId) => void }) {
  const t = appstore.app;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; setup: boolean } | null>(null);
  if (!keyOk) {
    return (
      <p className="playwiz__text">
        {t.needsKey}{" "}
        <TextButton onClick={() => go("key")}>{appstore.look(stepN("key"))}</TextButton>
      </p>
    );
  }
  const register = async () => {
    setBusy(true);
    setError(null);
    try {
      onIos(await api.ios.register(projectId));
    } catch (e) {
      setError({ text: message(e), setup: e instanceof ApiFailure && e.code === "ios_setup" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button busy={busy} busyLabel={t.registering} onClick={() => void register()}>
        {t.register}
      </Button>
      {error && (
        <ErrorLine>
          {error.text}
          {error.setup && (
            <>
              {" "}
              <TextButton onClick={() => go("key")}>{appstore.fix(stepN("key"))}</TextButton>
            </>
          )}
        </ErrorLine>
      )}
    </>
  );
}

function Find({ projectId, onIos }: { projectId: string; onIos: (s: IosState) => void }) {
  const t = appstore.app;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const find = async () => {
    setBusy(true);
    setError(null);
    try {
      onIos(await api.ios.appRecord(projectId));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button busy={busy} busyLabel={t.finding} onClick={() => void find()}>
        {t.find}
      </Button>
      {error && <ErrorLine>{error}</ErrorLine>}
    </>
  );
}
