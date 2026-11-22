"use client";

import { useState, type ReactNode } from "react";
import type { PlayConsoleStepId, PlayState, Project } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Address, withAddresses } from "@/components/ui/Address";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Checkbox } from "@/components/ui/Checkbox";
import { CopyButton } from "@/components/ui/CopyButton";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { genreName } from "@/content/gallery";
import { CONSOLE_ORDER, play, TEST_DAYS, TESTERS_MIN } from "@/content/play";
import { api, saveFile } from "@/lib/api";
import { aabStatus } from "./AabStep";
import type { Save } from "./usePlaySave";

const DAY = 86_400_000;
const shown = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** Today as YYYY-MM-DD on this device (the day the owner lives in). */
const today = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;

/** The personal accounts under the 12 testers / 14 days rule (made after 13 Nov 2023, or not sure). */
export const underRule = (state: PlayState) => state.progress.account.kind !== "organization" && state.progress.account.madeAfterRule !== false;
/** The Console steps that apply to this account, in order. */
export const consoleSteps = (state: PlayState): PlayConsoleStepId[] => CONSOLE_ORDER.filter((id) => id !== "testers" || underRule(state));

/** One value to paste: its name, the value as Play wants it, and Copy. */
function Paste({ label, value, shown: display, what, empty = play.console.noPrivacyUrl }: { label: string; value: string | null; shown?: ReactNode; what: string; empty?: string }) {
  return (
    <div className="playwiz__paste">
      {/* "package name" reads inside "Copy the package name"; as the value's own label it starts with a capital. */}
      <span className="field-hint">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
      {value ? (
        <>
          <span className="playwiz__value">{display ?? value}</span>
          <span className="playwiz__paste-actions">
            <CopyButton value={value} what={what} />
          </span>
        </>
      ) : (
        <span className="field-hint">{empty}</span>
      )}
    </div>
  );
}

/** Step 7: every Play Console part in order, with what to paste and which file to upload, each ticked when done; the
 * closed-test kit and the 14-day countdown for accounts under the rule; drafts for Apply for production. */
export function ConsoleStep({ project, state, save, now, picked }: { project: Project; state: PlayState; save: Save; now: number; picked: number }) {
  const t = play.console;
  const p = state.progress;
  const l = p.listing;
  const d = state.draft;
  const ids = consoleSteps(state);
  const done = new Set(p.consoleDone);
  const ticked = ids.filter((id) => done.has(id)).length;
  const rule = underRule(state);
  const title = l.title ?? d.title;
  const short = l.short ?? d.short;
  const full = l.full ?? d.full;
  const privacyUrl = l.hostedPrivacy && state.privacyPage?.live ? state.privacyPage.url : l.privacyUrl;
  const v = t.values;
  const what = t.copyWhat;

  const tick = (id: PlayConsoleStepId, on: boolean) => save({ consoleDone: on ? [...p.consoleDone.filter((x) => x !== id), id] : p.consoleDone.filter((x) => x !== id) });

  const aabDownload = state.aab && aabStatus(state.aab, now) === "done" ? <ActionButton look="text" label={t.files.aab} run={async () => saveFile(await api.android.download(project.id, state.aab!.id, "game.aab"))} /> : <span className="field-hint">{t.noAab}</span>;
  const extra: Partial<Record<PlayConsoleStepId, ReactNode>> = {
    create: (
      <>
        <Paste label={v.packageName} value={state.app.packageName} shown={<span className="figures"><Address value={state.app.packageName} /></span>} what={what(v.packageName)} />
        <Paste label={v.appName} value={title} what={what(v.appName)} />
        <Paste label={v.email} value={l.email} shown={<Address value={l.email ?? ""} />} what={what(v.email)} empty={t.noEmail} />
      </>
    ),
    privacy: <Paste label={v.privacyUrl} value={privacyUrl} shown={<span className="figures"><Address value={privacyUrl ?? ""} /></span>} what={what(v.privacyUrl)} />,
    category: (
      <>
        <Paste label={v.category} value={l.category ?? d.category} what={what(v.category)} />
        <Paste label={v.email} value={l.email} shown={<Address value={l.email ?? ""} />} what={what(v.email)} empty={t.noEmail} />
      </>
    ),
    listing: (
      <>
        <Paste label={v.title} value={title} what={what(v.title)} />
        <Paste label={v.short} value={short} what={what(v.short)} />
        <Paste label={v.full} value={full} shown={<span className="playwiz__clip">{full}</span>} what={what(v.full)} />
        {state.assets.icon ? (
          <p className="playwiz__files">
            <ActionButton look="text" label={t.filesZip} run={async () => saveFile(await api.play.zip(project.id))} />
            <span className="field-hint">{t.files.inZip([t.files.icon, state.assets.feature ? t.files.feature : null, picked ? t.files.shots(picked) : null].filter((x): x is string => !!x))}</span>
          </p>
        ) : (
          <span className="field-hint">{t.noPictures}</span>
        )}
      </>
    ),
    upload: <p className="playwiz__files">{aabDownload}</p>,
    testers: <TesterKit state={state} name={title} now={now} save={save} />,
    production: rule ? <ApplyDrafts state={state} name={title} short={short} /> : null,
  };

  return (
    <>
      <p className="field-hint">{t.moves}</p>
      <ButtonLink href={t.href} newTab look="quiet" size="small">
        {t.open}
      </ButtonLink>
      <p className="figures playwiz__meta" role="status">
        {t.progress(ticked, ids.length)}
      </p>
      <ol className="playwiz__console">
        {ids.map((id) => {
          const s = t.steps[id];
          const isDone = done.has(id);
          return (
            <li key={id} className="playwiz__cstep" data-done={isDone || undefined}>
              <h3 className="playwiz__h3">{s.title}</h3>
              <p className="playwiz__where">{s.where}</p>
              <p className="playwiz__text">{withAddresses(id === "production" && !rule && "older" in s ? s.older : s.text)}</p>
              {extra[id]}
              <Checkbox size="small" checked={isDone} onChange={(on) => tick(id, on)} className="playwiz__tick">
                {t.tick}
                <span className="sr-only">: {s.title}</span>
              </Checkbox>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The closed test: the link, the invite, the start day and the testers, and the countdown. */
function TesterKit({ state, name, now, save }: { state: PlayState; name: string; now: number; save: Save }) {
  const t = play.console.kit;
  const c = state.progress.closedTest;
  const [count, setCount] = useState(c.testers === null ? "" : String(c.testers));
  const [seen, setSeen] = useState(c.testers);
  const [bad, setBad] = useState(false);
  if (c.testers !== seen) {
    setSeen(c.testers);
    if (String(c.testers ?? "") !== count.trim()) setCount(c.testers === null ? "" : String(c.testers));
  }
  const commit = (raw: string) => {
    const s = raw.trim();
    if (!s) return save({ closedTest: { testers: null } });
    if (!/^\d{1,5}$/.test(s)) return setBad(true);
    setBad(false);
    if (Number(s) !== c.testers) save({ closedTest: { testers: Number(s) } });
  };
  const invite = t.invite(name, state.testersLink);
  const todayIso = today(now);
  const start = c.startedOn;
  const future = !!start && start > todayIso;
  const n = start && !future ? Math.floor(dayNumber(todayIso) - dayNumber(start)) + 1 : null;
  const from = start ? shown.format(new Date((dayNumber(start) + TEST_DAYS) * DAY)) : null;

  return (
    <div className="playwiz__kit">
      <h4 className="playwiz__h4">{t.title}</h4>
      <p className="playwiz__text">{t.link}</p>
      <Paste label={play.console.values.link} value={state.testersLink} shown={<span className="figures"><Address value={state.testersLink} /></span>} what={play.console.copyWhat(play.console.values.link)} />
      <h4 className="playwiz__h4">{t.inviteTitle}</h4>
      <Panel className="playwiz__policy" role="region" aria-label={t.inviteTitle} tabIndex={0}>
        {invite.split(/\n{2,}/).map((para, i) => (
          <p key={i}>{withAddresses(para)}</p>
        ))}
      </Panel>
      <CopyButton value={invite} what={play.console.copyWhat(play.console.values.invite)} />
      <ul className="playwiz__list">
        {t.tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <div className="playwiz__pair">
        <div className="ident__field">
          <TextField
            id="play-test-start"
            type="date"
            label={t.started.label}
            hint={t.started.hint}
            value={start ?? ""}
            min="2023-01-01"
            max={todayIso}
            onChange={(e) => {
              const v = e.target.value;
              // The API's range: from 2023 to today (a day it would refuse isn't sent).
              if (!v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2023-01-01" && v <= todayIso)) save({ closedTest: { startedOn: v || null } });
            }}
          />
        </div>
        <div className="ident__field">
          <TextField
            id="play-test-count"
            label={t.testers.label}
            hint={t.testers.hint}
            error={bad ? t.badNumber : null}
            value={count}
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            onChange={(e) => {
              setCount(e.target.value);
              if (/^\d{0,5}$/.test(e.target.value.trim())) setBad(false);
            }}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
          />
        </div>
      </div>
      <div className="playwiz__countdown" role="status">
        {!start ? (
          <p className="field-hint">{t.notStarted}</p>
        ) : future ? (
          <ErrorLine alert={false}>{t.future}</ErrorLine>
        ) : (
          <>
            <p className="playwiz__day">{n! > TEST_DAYS ? t.over : t.day(n!)}</p>
            {n! <= TEST_DAYS && from && <Callout>{t.from(from)}</Callout>}
            {c.testers !== null && c.testers < TESTERS_MIN && <ErrorLine alert={false}>{t.fewer(c.testers)}</ErrorLine>}
          </>
        )}
      </div>
    </div>
  );
}

/** Drafts for the three sections of Apply for production, from the game's name, genre and short line. */
function ApplyDrafts({ state, name, short }: { state: PlayState; name: string; short: string }) {
  const t = play.console.apply;
  const testers = state.progress.closedTest.testers;
  const genre = state.genre ? genreName[state.genre].toLowerCase() : t.genreFallback;
  const text = { test: t.test(testers !== null ? String(testers) : String(TESTERS_MIN)), game: t.game(name, genre, short), ready: t.ready };
  return (
    <div className="playwiz__kit">
      <h4 className="playwiz__h4">{t.title}</h4>
      <p className="playwiz__text">{t.lead}</p>
      {t.sections.map((s) => (
        <div key={s.id} className="playwiz__draft">
          <h5 className="playwiz__h5">{s.title}</h5>
          <Panel className="playwiz__policy" role="region" aria-label={s.title} tabIndex={0}>
            {text[s.id].split(/\n{2,}/).map((para, i) => (
              <p key={i}>{withAddresses(para)}</p>
            ))}
          </Panel>
          <CopyButton value={text[s.id]} what={s.copyWhat} />
        </div>
      ))}
    </div>
  );
}
