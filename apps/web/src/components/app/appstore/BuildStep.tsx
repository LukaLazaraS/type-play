"use client";

import { useState } from "react";
import type { AppStoreState, AppStoreStepId, IosBuild, IosState, Project } from "@typeplay/shared";
import { useNow } from "@/components/app/useNow";
import { ActionButton } from "@/components/ui/ActionButton";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { CheckLines, type CheckStatus } from "@/components/ui/CheckLines";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Pulse } from "@/components/ui/Pulse";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { withAddresses } from "@/components/ui/Address";
import { appstore, IOS_ACTIVE, IOS_STAGES, stepN, versionOk } from "@/content/appstore";
import { api, ApiFailure } from "@/lib/api";
import { clock } from "@/lib/format";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** A refused start: its sentence and the step that fixes it (by the API's code). */
type Refusal = { text: string; step: AppStoreStepId | null; business: boolean };
function refusalOf(e: unknown, first: AppStoreStepId | null): Refusal {
  const code = e instanceof ApiFailure ? e.code : null;
  const step: AppStoreStepId | null = code === "ios_setup" ? first : code === "ios_app_record" ? "app" : code === "ios_cert_limit" ? "codemagic" : null;
  return { text: message(e), step, business: code === "ios_agreement" };
}

/** Whether the build step shows its own hot action (Build for TestFlight, Build this version, Build again, Open the chat):
 * no build yet, a stopped or failed one, or one Apple marked invalid. */
export function buildActs(state: AppStoreState): boolean {
  const b = state.build;
  return !b || (!IOS_ACTIVE.includes(b.status) && !(b.status === "done" && b.testflight !== "invalid"));
}

/** What the first build still needs, in order, each with the step that does it. */
type Need = { id: string; text: string; step: AppStoreStepId };
function needs(state: AppStoreState): Need[] {
  const t = appstore.build.missing;
  const a = state.account;
  const out: Need[] = [];
  if (!a.ascKey?.check?.ok) out.push({ id: "key", text: t.key, step: "key" });
  if (!a.codemagic?.check?.ok) out.push({ id: "codemagic", text: t.codemagic, step: "codemagic" });
  if (!state.app.bundleRegistered) out.push({ id: "register", text: t.register, step: "app" });
  if (!state.app.appRecord) out.push({ id: "record", text: t.record, step: "app" });
  return out;
}

/**
 * Step 5: the version and Build for TestFlight; the build live over the game's event stream (each stage a line: ticks,
 * the breathing dot on the one running now, the elapsed clock), Stop while it can be stopped; then Apple's processing,
 * TestFlight's steps for the owner's iPhone, and Details (the checks, the .ipa, the log); a failure in one sentence with
 * what to do and the step that fixes it.
 */
export function BuildStep({ state, project, onBuild, onIos, go }: { state: AppStoreState; project: Project; onBuild: (b: IosBuild) => void; onIos: (s: IosState) => void; go: (step: AppStoreStepId) => void }) {
  const t = appstore.build;
  const b = state.build;
  const active = !!b && IOS_ACTIVE.includes(b.status);
  const tick = useNow(active);
  const [busy, setBusy] = useState<"build" | "stop" | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const missing = needs(state);
  const gameBuilding = project.status === "running";

  const build = async () => {
    setBusy("build");
    setRefusal(null);
    try {
      onBuild(await api.ios.build(project.id, { version: state.currentVersion }));
    } catch (e) {
      setRefusal(refusalOf(e, missing[0]?.step ?? "key"));
    } finally {
      setBusy(null);
    }
  };
  const stop = async () => {
    setBusy("stop");
    setStopError(null);
    try {
      onBuild(await api.ios.cancel(project.id, b!.id));
    } catch (e) {
      setStopError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const buildButton = (label: string) => (
    <>
      <div className="playwiz__action">
        <Button disabled={gameBuilding || missing.length > 0} busy={busy === "build"} busyLabel={appstore.starting} onClick={() => void build()}>
          {label}
        </Button>
        <span className="figures">{t.time}</span>
      </div>
      <p className="field-hint">{t.minutes}</p>
      {refusal && (
        <>
          <ErrorLine>
            {refusal.text}
            {refusal.step && (
              <>
                {" "}
                <TextButton onClick={() => go(refusal.step!)}>{appstore.fix(stepN(refusal.step))}</TextButton>
              </>
            )}
          </ErrorLine>
          {refusal.business && (
            <ButtonLink href={appstore.ascBusinessHref} newTab look="quiet" size="small">
              {appstore.key.openBusiness}
            </ButtonLink>
          )}
        </>
      )}
    </>
  );

  let body;
  if (!b || b.status === "cancelled") {
    const older = state.olderBuild;
    body = (
      <>
        {b?.status === "cancelled" && <p className="playwiz__text">{t.cancelled}</p>}
        {older && !b && <Callout>{t.older(older.versionN, state.currentVersion)}</Callout>}
        {buildButton(older && !b ? t.buildThis : b ? t.again : t.build)}
      </>
    );
  } else if (active) {
    const since = b.startedAt ?? b.queuedAt;
    const at = IOS_STAGES.indexOf(b.status);
    const word = (b.step ?? t.stages[b.status] ?? "") + (b.status === "queued" && b.queue && b.queue.position > 0 ? `: ${t.ahead(b.queue.position)}` : "");
    body = (
      <Panel className="playwiz__live" data-status={b.status}>
        <p className="playwiz__live-line">
          <b role="status">{word}</b>
        </p>
        <p className="figures playwiz__meta">
          {since && `${clock(since, tick)} · `}
          {t.time}
        </p>
        <CheckLines lines={IOS_STAGES.map((s, i) => ({ id: s, status: (i < at ? "ok" : i === at ? "now" : "todo") as CheckStatus, text: t.stages[s], still: i === at && s === "queued" }))} />
        <p className="field-hint">{t.leave}</p>
        {b.codemagicUrl && (
          <TextLink href={b.codemagicUrl} newTab standalone>
            {t.onCodemagic}
          </TextLink>
        )}
        {b.status === "publishing" ? (
          <p className="field-hint">{t.noStop}</p>
        ) : (
          <Button look="quiet" size="small" busy={busy === "stop"} busyLabel={t.stopping} onClick={() => void stop()}>
            {t.stop}
          </Button>
        )}
        {stopError && <ErrorLine>{stopError}</ErrorLine>}
      </Panel>
    );
  } else if (b.status === "done") {
    body = (
      <>
        <Callout mark={b.testflight === "invalid" ? "dot" : "check"}>{b.testflight === "ready" ? t.testflight.ready : t.uploaded}</Callout>
        <p className="figures playwiz__meta">{t.meta(b.version, b.buildNumber, b.minutes)}</p>
        {b.testflight === "processing" && (
          <p className="playwiz__live-line">
            <Pulse />
            <span role="status">{t.testflight.processing}</span>
          </p>
        )}
        {b.testflight === "invalid" && (
          <>
            <ErrorLine>{b.failMessage ?? t.testflight.invalid}</ErrorLine>
            <p className="playwiz__text">{t.todo.publish}</p>
          </>
        )}
        <section className="playwiz__part" aria-labelledby="ios-tf">
          <h3 id="ios-tf" className="playwiz__h3">
            {t.tfTitle}
          </h3>
          <ol className="playwiz__list">
            {t.tfSteps.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
          <div className="playwiz__action">
            <ButtonLink href={t.tfAppHref} newTab look="quiet" size="small">
              {t.tfApp}
            </ButtonLink>
            {state.links.testflight && (
              <TextLink href={state.links.testflight} newTab standalone>
                {t.openTestflight}
              </TextLink>
            )}
          </div>
          <p className="field-hint">{t.tfNote}</p>
        </section>
        <Details build={b} projectId={project.id} />
        {b.testflight === "invalid" && buildButton(t.again)}
      </>
    );
  } else {
    // failed
    const code = b.failCode;
    const fix = code ? t.fixStep[code] : undefined;
    // The API's sentence already names the fix; ours only stands in when it sent none.
    const say = code && !b.failMessage ? t.todo[code] : null;
    body = (
      <>
        <ErrorLine>{withAddresses(b.failMessage ?? t.failed)}</ErrorLine>
        {(say || fix) && (
          <p className="playwiz__text">
            {say}
            {say && fix && " "}
            {fix && <TextButton onClick={() => go(fix)}>{appstore.fix(stepN(fix))}</TextButton>}
          </p>
        )}
        {code === "agreement" && (
          <ButtonLink href={appstore.ascBusinessHref} newTab look="quiet" size="small">
            {appstore.key.openBusiness}
          </ButtonLink>
        )}
        {code === "minutes" && (
          <ButtonLink href={t.billingHref} newTab look="quiet" size="small">
            {t.billing}
          </ButtonLink>
        )}
        {code === "game" ? <ButtonLink href={`/games/${project.id}`}>{t.chat}</ButtonLink> : buildButton(t.again)}
        <Details build={b} projectId={project.id} />
      </>
    );
  }

  // While a build runs its live status comes first (at 390px with 200% text it started below the first screen).
  return (
    <>
      {active && body}
      <p className="playwiz__text">{t.current(state.currentVersion)}</p>
      <Version state={state} projectId={project.id} onIos={onIos} locked={active} />
      {missing.length > 0 && !active && (
        <section className="playwiz__part" aria-labelledby="ios-needs">
          <h3 id="ios-needs" className="playwiz__h3">
            {t.needs}
          </h3>
          <CheckLines lines={missing.map((m) => ({ id: m.id, status: "todo", text: m.text, action: <TextButton onClick={() => go(m.step)}>{appstore.look(stepN(m.step))}</TextButton> }))} />
        </section>
      )}
      {!active && body}
      {gameBuilding && <p className="field-hint">{t.gameBuilding}</p>}
    </>
  );
}

/** "Version 1.0" and a way to raise it (only up; the API refuses a lower one in a sentence). */
function Version({ state, projectId, onIos, locked }: { state: AppStoreState; projectId: string; onIos: (s: IosState) => void; locked: boolean }) {
  const t = appstore.build;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(state.app.version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const v = value.trim();
    if (!versionOk(v)) return setError(t.versionBad);
    if (v === state.app.version) return setOpen(false);
    setBusy(true);
    setError(null);
    try {
      onIos(await api.ios.update(projectId, { version: v }));
      setOpen(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="playwiz__part">
      <p className="figures playwiz__meta">{t.numbers(state.app.version, state.app.buildNumber + 1)}</p>
      {!locked && (
        <TextButton
          look="standalone"
          aria-expanded={open}
          aria-controls="ios-version"
          onClick={() => {
            setValue(state.app.version);
            setError(null);
            setOpen((v) => !v);
          }}
        >
          {open ? t.versionKeep : t.versionChange}
        </TextButton>
      )}
      {open && !locked && (
        <div id="ios-version" className="playwiz__part">
          <div className="ident__field playwiz__number">
            <TextField
              id="ios-version-field"
              label={t.versionLabel}
              hint={t.versionHint}
              error={error}
              value={value}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={14}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void save()}
            />
          </div>
          <Button look="quiet" size="small" busy={busy} busyLabel={appstore.app.saving} onClick={() => void save()}>
            {t.versionSave}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A build's checks, its .ipa (a 10-minute link made with the owner's Codemagic token) and its log, on demand. */
function Details({ build, projectId }: { build: IosBuild; projectId: string }) {
  const t = appstore.build;
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [logBusy, setLogBusy] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const showLog = async () => {
    if (logOpen) return setLogOpen(false);
    setLogOpen(true);
    if (log !== null) return;
    setLogBusy(true);
    setLogError(null);
    try {
      setLog(await api.ios.log(projectId, build.id));
    } catch (e) {
      setLogError(message(e));
      setLogOpen(false);
    } finally {
      setLogBusy(false);
    }
  };
  const ipa = async () => {
    // The tab opens inside the press (a popup blocker allows that only there), then goes to the link.
    const tab = window.open("", "_blank");
    try {
      const link = await api.ios.ipaLink(projectId, build.id);
      if (tab) {
        tab.opener = null;
        tab.location.href = link.url;
      } else window.location.href = link.url;
    } catch (e) {
      tab?.close();
      throw e;
    }
  };
  return (
    <div className="playwiz__part">
      <TextButton look="standalone" aria-expanded={open} aria-controls={`ios-details-body-${build.id}`} onClick={() => setOpen((v) => !v)}>
        {t.details}
      </TextButton>
      {open && (
        <div id={`ios-details-body-${build.id}`} className="playwiz__part">
          {build.checks.length > 0 && (
            <>
              <h4 className="playwiz__h4">{t.checks}</h4>
              <p className="field-hint">{t.checksLead}</p>
              <CheckLines lines={build.checks.map((c) => ({ id: c.id, status: c.ok ? "ok" : "fail", text: withAddresses(c.text) }))} />
            </>
          )}
          {build.hasIpa && (
            <>
              <ActionButton label={t.ipa} busyLabel={t.ipaGetting} run={ipa} />
              <p className="field-hint">{t.ipaNote}</p>
            </>
          )}
          {build.codemagicUrl && (
            <TextLink href={build.codemagicUrl} newTab standalone>
              {t.onCodemagic}
            </TextLink>
          )}
          <Button look="quiet" size="small" aria-expanded={logOpen} busy={logBusy} busyLabel={t.logGetting} onClick={() => void showLog()}>
            {logOpen && log !== null ? t.logHide : t.log}
          </Button>
          {logError && <ErrorLine>{logError}</ErrorLine>}
          {logOpen && (log ?? build.logTail) && (
            <Panel className="builds__panel playwiz__wide" role="region" aria-label={t.log} tabIndex={0}>
              <pre className="builds__log figures">{log ?? build.logTail}</pre>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
