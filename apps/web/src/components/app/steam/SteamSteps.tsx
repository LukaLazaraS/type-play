"use client";

import { Fragment, useEffect, useState } from "react";
import type { SteamPicture, SteamState } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Address, withAddresses } from "@/components/ui/Address";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Checkbox } from "@/components/ui/Checkbox";
import { CopyButton } from "@/components/ui/CopyButton";
import { TextArea, TextField } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Picture } from "@/components/ui/Picture";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { CAPSULE_NAMES, ruleOf, steam, type SteamRuleId } from "@/content/steam";
import { api, saveFile } from "@/lib/api";
import type { SteamSave } from "./useSteamSave";

/** A line with folder paths in it ("tools/ContentBuilder"): each path whole while it fits, else broken after a "/" (ui/Address),
 * never inside a folder's name. */
const withPaths = (line: string) => line.split(/(\s+)/).map((w, i) => (/\w\/\w/.test(w) ? <Address key={i} value={w} /> : w));

/** A line with "SmartScreen" in it: the name may break between its halves ("Smart" / "Screen"), never inside one
 * (P4: at 280 px and 200% text it broke as "SmartScre / en"). */
const withSmartScreen = (line: string) =>
  line.split("SmartScreen").map((piece, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          Smart
          <wbr />
          Screen
        </>
      )}
      {withAddresses(piece)}
    </Fragment>
  ));

const todayIso = () => new Date().toISOString().slice(0, 10);
const dayOk = (v: string) => !v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2013-01-01" && v <= todayIso());

/** The rules a step relies on (Valve's, itch.io's, Microsoft's), each with its page, and whose pages and when they were read. */
export function Rules({ ids }: { ids: SteamRuleId[] }) {
  const rules = ids.map(ruleOf);
  const by = [...new Set(rules.map((r) => r.by))];
  const days = [...new Set(rules.map((r) => r.read as string))].sort();
  return (
    <Panel className="playwiz__box steamwiz__rules">
      <ul className="playwiz__list">
        {rules.map((r) => (
          <li key={r.id}>
            {withAddresses(r.rule)}{" "}
            <TextLink href={r.url} target="_blank" rel="noopener noreferrer">
              {steam.source(r.by)}
            </TextLink>
          </li>
        ))}
      </ul>
      <p className="figures playwiz__meta">{steam.checked(by, days)}</p>
    </Panel>
  );
}

/** Step 1: make the Windows app, download it, and what SmartScreen and Smart App Control may do the first time. */
export function BuildStep({ projectId, state, onState }: { projectId: string; state: SteamState; onState: (s: SteamState) => void }) {
  const t = steam.build;
  const b = state.build;
  const making = b.status === "making";
  const has = !!b.id && b.versionN !== null && !b.expired;
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState(false);
  return (
    <>
      {has && (
        <div className="playwiz__part">
          <p className="playwiz__text">
            <b>{t.madeOf(b.versionN!)}</b>
            {b.expiresAt && ` · ${t.keeps(b.expiresAt)}`}
          </p>
          {b.versionN !== state.currentVersion && <Callout>{t.older(b.versionN!, state.currentVersion)}</Callout>}
          <ActionButton look="hot" label={t.download(b.bytes ?? 0)} run={async () => saveFile(await api.steam.download(projectId))} />
          {b.icon && <p className="acct__note">{t.icon[b.icon]}</p>}
          {b.sha256 && (
            // A hash is machine text: a <pre> that breaks anywhere once it is wider than its line.
            <pre className="figures playwiz__meta steamwiz__sha">
              {t.sha} {b.sha256}
            </pre>
          )}
        </div>
      )}
      {b.expired && <Callout>{t.expired}</Callout>}
      {b.status === "failed" && (
        <Panel className="playwiz__box" role="alert">
          <p className="playwiz__text">
            <b>{t.failed}</b> {b.failMessage}
          </p>
          {b.failCode === "game" && <ButtonLink href={`/games/${projectId}`}>{t.chat}</ButtonLink>}
          {b.logTail && (
            <Button look="quiet" size="small" aria-expanded={log} onClick={() => setLog((o) => !o)}>
              {t.details}
            </Button>
          )}
          {log && b.logTail && (
            <pre className="builds__log figures steamwiz__log" tabIndex={0} aria-label={t.details}>
              {b.logTail}
            </pre>
          )}
        </Panel>
      )}
      <div className="playwiz__part">
        {making ? (
          <p className="playwiz__text" role="status">
            {t.making}
          </p>
        ) : (
          <Button
            look={has || (b.status === "failed" && b.failCode === "game") ? "quiet" : "hot"}
            aria-disabled={b.leftToday <= 0 || undefined}
            onClick={() => {
              if (b.leftToday <= 0) return;
              setError(null);
              api.steam.build(projectId).then(onState, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
            }}
          >
            {has ? t.again : t.make}
          </Button>
        )}
        {error && (
          <p className="field-hint" role="alert">
            {error}
          </p>
        )}
        <p className="figures playwiz__meta">{b.leftToday > 0 ? t.left(b.leftToday) : t.none}</p>
      </div>
      <Panel className="playwiz__box steamwiz__smart" role="group" aria-labelledby="steam-smart">
        <h3 id="steam-smart" className="playwiz__h3">
          {t.smartTitle}
        </h3>
        {t.smart.map((line) => (
          <p key={line} className="playwiz__text">
            {withSmartScreen(line)}
          </p>
        ))}
        <p className="playwiz__text">{t.keys}</p>
      </Panel>
      <Rules ids={t.rules} />
    </>
  );
}

/** Step 2: their own Steamworks account and the fee (the day it was paid starts Valve's 21-day wait). */
export function AccountStep({ state, save }: { state: SteamState; save: SteamSave }) {
  const t = steam.account;
  const a = state.progress.account;
  const [fee, setFee] = useState(a.feePaidOn ?? "");
  return (
    <>
      <Rules ids={t.rules} />
      <ButtonLink look={a.ready ? "quiet" : "hot"} href={t.href} target="_blank" rel="noopener noreferrer">
        {t.open}
      </ButtonLink>
      <p className="playwiz__text">{t.after}</p>
      <Checkbox checked={a.ready} onChange={(ready) => save({ account: { ready } })}>
        {t.ready}
      </Checkbox>
      <div className="ident__field steamwiz__whole">
        <TextField
          id="steam-fee-day"
          type="date"
          label={t.feeDay.label}
          hint={t.feeDay.hint}
          optional
          value={fee}
          min="2013-01-01"
          max={todayIso()}
          onChange={(e) => {
            const v = e.target.value;
            setFee(v);
            if (dayOk(v)) save({ account: { feePaidOn: v || null } });
          }}
        />
      </div>
    </>
  );
}

/** Step 5: the IDs, SteamPipe's script and command, and the checks before review. */
export function UploadStep({ state, save }: { state: SteamState; save: SteamSave }) {
  const t = steam.upload;
  const p = state.progress;
  const [appId, setAppId] = useState(p.appId ?? "");
  const [depotId, setDepotId] = useState(p.depotId ?? "");
  const digits = (v: string) => !v || /^[1-9]\d{0,9}$/.test(v);
  return (
    <>
      <div className="playwiz__part" role="group" aria-labelledby="steam-ids">
        <h3 id="steam-ids" className="playwiz__h3">
          {t.ids}
        </h3>
        <div className="playwiz__pair">
          <div className="ident__field steamwiz__whole">
            <TextField
              id="steam-app-id"
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="next"
              label={t.appId.label}
              hint={t.appId.hint}
              error={digits(appId) ? null : t.appId.hint}
              value={appId}
              onChange={(e) => {
                const v = e.target.value.trim();
                setAppId(v);
                if (digits(v)) save({ appId: v || null }, { delay: 600 });
              }}
            />
          </div>
          <div className="ident__field steamwiz__whole">
            <TextField
              id="steam-depot-id"
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="done"
              label={t.depotId.label}
              hint={t.depotId.hint}
              error={!digits(depotId) ? t.depotId.hint : depotId && depotId === appId ? t.depotId.same : null}
              value={depotId}
              onChange={(e) => {
                const v = e.target.value.trim();
                setDepotId(v);
                if (digits(v) && (!v || v !== appId)) save({ depotId: v || null }, { delay: 600 });
              }}
            />
          </div>
        </div>
      </div>
      <ol className="playwiz__list steamwiz__how">
        {t.how.map((line) => (
          <li key={line}>{withPaths(line)}</li>
        ))}
      </ol>
      <div className="playwiz__paste">
        <h3 className="playwiz__h3">
          {t.script} <span className="figures playwiz__meta">{withAddresses(state.upload.scriptName)}</span>
        </h3>
        <pre className="steamwiz__code" tabIndex={0} aria-label={t.script}>
          {state.upload.script}
        </pre>
        <span className="playwiz__paste-actions">
          <CopyButton value={state.upload.script} what={t.script} label={t.copyScript} />
          <TextButton onClick={() => saveFile({ blob: new Blob([state.upload.script], { type: "text/plain" }), name: state.upload.scriptName })}>
            {t.downloadScript}
          </TextButton>
        </span>
      </div>
      <div className="playwiz__paste">
        <h3 className="playwiz__h3">{t.command}</h3>
        <pre className="steamwiz__code" tabIndex={0} aria-label={t.command}>
          {state.upload.command}
        </pre>
        <CopyButton value={state.upload.command} what={t.command} label={t.copyCommand} />
      </div>
      <p className="acct__note">{t.gui}</p>
      <Rules ids={t.rules} />
      <Checkbox checked={p.uploaded} onChange={(uploaded) => save({ uploaded })}>
        {t.uploaded}
      </Checkbox>
      {p.uploaded && (!p.appId || !p.depotId) && <p className="field-hint">{t.idsMissing}</p>}
    </>
  );
}

/** One fetch per picture and set while the page is open. */
const fetched = new Map<string, Promise<string>>();
function useSteamPicture(projectId: string, name: string, stamp: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const key = `${projectId}/${name}/${stamp}`;
    let p = fetched.get(key);
    if (!p) {
      p = api.steam.file(projectId, name).then((blob) => URL.createObjectURL(blob));
      fetched.set(key, p);
      p.catch(() => fetched.delete(key));
    }
    let live = true;
    p.then(
      (u) => live && setUrl(u),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [projectId, name, stamp]);
  return { url, failed };
}

/** One picture with its download. `label` shows under it ("1", "Header capsule"); `name` says what it is to a screen
 * reader (its alt text, and the download's name: twelve "Download" buttons are otherwise the same). */
function Shot({ projectId, picture, stamp, label, name }: { projectId: string; picture: SteamPicture; stamp: string | null; label: string; name: string }) {
  const { url, failed } = useSteamPicture(projectId, picture.name, stamp);
  const t = steam.pictures;
  return (
    <li className="playwiz__shot steamwiz__pic">
      <Picture src={url} alt={name} width={picture.width} height={picture.height} waiting={failed ? t.none : t.loading} />
      <span className="figures playwiz__picmeta">
        {label} · {picture.width}×{picture.height}
      </span>
      <TextButton
        aria-label={t.oneOf(name)}
        onClick={() => {
          void api.steam.file(projectId, picture.name).then((blob) => saveFile({ blob, name: picture.name }));
        }}
      >
        {t.one}
      </TextButton>
    </li>
  );
}

/** Step 3: the screenshots and the seven capsules, taken from the game. */
export function PicturesStep({ projectId, state, save, onState }: { projectId: string; state: SteamState; save: SteamSave; onState: (s: SteamState) => void }) {
  const t = steam.pictures;
  const a = state.assets;
  const making = a.status === "making";
  const has = a.shots.length > 0 && a.versionN !== null;
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <div className="playwiz__part">
        {making ? (
          <p className="playwiz__text" role="status">
            {t.making}
          </p>
        ) : (
          <Button
            look={has ? "quiet" : "hot"}
            aria-disabled={a.leftToday <= 0 || undefined}
            onClick={() => {
              if (a.leftToday <= 0) return;
              setError(null);
              api.steam.pictures(projectId).then(onState, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
            }}
          >
            {has ? t.again : t.make}
          </Button>
        )}
        {has && <ActionButton label={t.all} busyLabel={t.gettingAll} run={async () => saveFile(await api.steam.zip(projectId))} />}
        {error && (
          <p className="field-hint" role="alert">
            {error}
          </p>
        )}
        {a.status === "failed" && (
          <p className="field-hint" role="alert">
            {t.failed} {a.failMessage}
          </p>
        )}
        <p className="figures playwiz__meta">{t.left(Math.max(0, a.leftToday))}</p>
      </div>
      {has && (
        <>
          <p className="playwiz__text">
            <b>{t.madeOf(a.versionN!)}</b>
          </p>
          {a.versionN !== state.currentVersion && <Callout>{t.older(a.versionN!, state.currentVersion)}</Callout>}
          <h3 className="playwiz__h3">{t.shots(a.shots.length)}</h3>
          <ul className="playwiz__shots" data-orientation="landscape">
            {a.shots.map((s, i) => (
              <Shot key={s.name} projectId={projectId} picture={s} stamp={a.madeAt} label={`${i + 1}`} name={t.shot(i + 1)} />
            ))}
          </ul>
          <h3 className="playwiz__h3">{t.capsules}</h3>
          <Callout>{t.look}</Callout>
          <ul className="playwiz__shots steamwiz__capsules" data-orientation="landscape">
            {a.capsules.map((c) => (
              <Shot key={c.name} projectId={projectId} picture={c} stamp={a.madeAt} label={c.role ? CAPSULE_NAMES[c.role] : c.name} name={c.role ? CAPSULE_NAMES[c.role] : c.name} />
            ))}
          </ul>
        </>
      )}
      <Rules ids={t.rules} />
      <Checkbox checked={state.progress.picturesUp} onChange={(picturesUp) => save({ picturesUp })}>
        {t.up}
      </Checkbox>
    </>
  );
}

type TextKey = "short" | "about" | "steamAi" | "itchAi";
function Words({ k, state, save, max, grow }: { k: TextKey; state: SteamState; save: SteamSave; max: number; grow: number }) {
  const t = steam.texts;
  const own = state.progress.texts[k];
  const [value, setValue] = useState(own ?? state.draft[k]);
  const words = t[k];
  return (
    <div className="playwiz__paste steamwiz__words">
      <div className="ident__field playwiz__wide">
        <TextArea
          id={`steam-${k}`}
          label={words.label}
          hint={words.hint}
          value={value}
          grow={grow}
          maxLength={max}
          onChange={(e) => {
            const v = e.target.value;
            setValue(v);
            save({ texts: { [k]: v.trim() && v !== state.draft[k] ? v : null } }, { delay: 800 });
          }}
        />
      </div>
      <span className="playwiz__paste-actions">
        <CopyButton value={value} what={words.label} label={t.copy} />
        {own !== null && (
          <TextButton
            onClick={() => {
              setValue(state.draft[k]);
              save({ texts: { [k]: null } });
            }}
          >
            {t.reset}
          </TextButton>
        )}
      </span>
    </div>
  );
}

/** Step 4: the store texts and the AI answers, drafted by code from the game's records, editable, each with Copy; then
 * the store page sent for review and the day it went public as Coming Soon (Valve's order: before the upload). */
export function TextsStep({ state, save }: { state: SteamState; save: SteamSave }) {
  const t = steam.texts;
  const f = state.draft.facts;
  const r = state.progress.release;
  const [day, setDay] = useState(r.comingSoonOn ?? "");
  const facts = [
    t.facts.models(f.models),
    f.codeArt && t.facts.art,
    f.codeSound && t.facts.sound,
    f.library.length > 0 && t.facts.library(f.library.length),
    f.files.length > 0 && t.facts.files(f.files.length),
    f.pictures > 0 && t.facts.pictures(f.pictures),
  ].filter((x): x is string => !!x);
  return (
    <>
      <Words k="short" state={state} save={save} max={600} grow={160} />
      <Words k="about" state={state} save={save} max={8000} grow={360} />
      <Panel className="playwiz__box" role="group" aria-labelledby="steam-facts">
        <h3 id="steam-facts" className="playwiz__h3">
          {t.facts.title}
        </h3>
        <ul className="playwiz__list">
          {facts.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="playwiz__text">{t.drafted}</p>
      </Panel>
      <Words k="steamAi" state={state} save={save} max={8000} grow={360} />
      <Words k="itchAi" state={state} save={save} max={8000} grow={240} />
      <Rules ids={t.rules} />
      <Checkbox checked={state.progress.textsDone} onChange={(textsDone) => save({ textsDone })}>
        {t.done}
      </Checkbox>
      <h3 id="steam-review" className="playwiz__h3">
        {t.review.title}
      </h3>
      <p className="playwiz__text">{t.review.text}</p>
      <Rules ids={t.review.rules} />
      <Checkbox checked={r.pageSent} onChange={(pageSent) => save({ release: { pageSent } })}>
        {t.pageSent}
      </Checkbox>
      <div className="ident__field steamwiz__whole">
        <TextField
          id="steam-coming-soon"
          type="date"
          label={t.comingSoon.label}
          hint={t.comingSoon.hint}
          optional
          value={day}
          min="2013-01-01"
          max={todayIso()}
          onChange={(e) => {
            const v = e.target.value;
            setDay(v);
            if (dayOk(v)) save({ release: { comingSoonOn: v || null } });
          }}
        />
      </div>
    </>
  );
}

/** Step 6: the earliest release day from Valve's waits, and the build sent for review. */
export function ReleaseStep({ state, save }: { state: SteamState; save: SteamSave }) {
  const t = steam.release;
  const r = state.progress.release;
  const d = state.dates;
  return (
    <>
      <Panel className="playwiz__box" aria-live="polite">
        {d.earliest ? <p className="playwiz__text"><b>{t.earliest(d.earliest)}</b></p> : <p className="playwiz__text">{t.noDates}</p>}
        {(d.afterFee || d.afterComingSoon) && (
          <ul className="playwiz__list">
            {d.afterFee && <li>{t.afterFee(d.afterFee)}</li>}
            {d.afterComingSoon && <li>{t.afterComingSoon(d.afterComingSoon)}</li>}
          </ul>
        )}
      </Panel>
      <Checkbox checked={r.buildSent} onChange={(buildSent) => save({ release: { buildSent } })}>
        {t.buildSent}
      </Checkbox>
      <Rules ids={t.rules} />
    </>
  );
}
