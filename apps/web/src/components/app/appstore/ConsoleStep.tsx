"use client";

import type { ReactNode } from "react";
import type { AppStoreCheckItem, AppStoreConsoleStepId, AppStoreState, AppStoreStepId } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Address, withAddresses } from "@/components/ui/Address";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Checkbox } from "@/components/ui/Checkbox";
import { CheckLines } from "@/components/ui/CheckLines";
import { TextButton } from "@/components/ui/TextButton";
import { appstore, CATEGORIES, CONSOLE_ORDER, stepN } from "@/content/appstore";
import { api, saveFile } from "@/lib/api";
import { pickedShots } from "./ListingPictures";
import { Paste } from "./Paste";
import type { Save } from "./useAppStoreSave";

const GROUPS: AppStoreCheckItem["group"][] = ["app", "build", "listing", "declarations"];

/**
 * Step 7: the check before sending (by group, each line with the step that fixes it), then every App Store Connect part
 * in order with where it is, what to answer, the values to paste with Copy, the files, and a Done tick each; the age
 * rating's suggested answers and the "Data Not Collected" confirmation sit in their parts.
 */
export function ConsoleStep({ state, projectId, save, go }: { state: AppStoreState; projectId: string; save: Save; go: (step: AppStoreStepId) => void }) {
  const t = appstore.console;
  const p = state.progress;
  const l = p.listing;
  const d = state.draft;
  const done = new Set(p.consoleDone);
  const ticked = CONSOLE_ORDER.filter((id) => done.has(id)).length;
  const count = (s: AppStoreCheckItem["status"]) => state.checks.filter((c) => c.status === s).length;
  const [fail, warn, todo] = [count("fail"), count("warn"), count("todo")];
  const privacyUrl = l.hostedPrivacy && state.privacyPage?.live ? state.privacyPage.url : l.privacyUrl;
  const category = l.category ?? d.category;
  const v = t.values;
  const r = state.rating;
  const picked = pickedShots(state).length;
  const build = state.build?.status === "done" ? state.build : null;
  const figures = (value: string) => (
    <span className="figures">
      <Address value={value} />
    </span>
  );

  const tick = (id: AppStoreConsoleStepId, on: boolean) => save({ consoleDone: on ? [...p.consoleDone.filter((x) => x !== id), id] : p.consoleDone.filter((x) => x !== id) });

  const extra: Partial<Record<AppStoreConsoleStepId, ReactNode>> = {
    agreements: (
      <ButtonLink href={appstore.ascBusinessHref} newTab look="quiet" size="small">
        {appstore.key.openBusiness}
      </ButtonLink>
    ),
    "app-info": (
      <>
        <Paste label={v.subtitle} value={l.subtitle ?? d.subtitle} />
        <Paste label={v.category} value={CATEGORIES[category]} />
        {l.category2 && <Paste label={v.category2} value={CATEGORIES[l.category2]} />}
        <Paste label={v.rights} value={d.thirdPartyContent ? t.rightsYes : t.rightsNo} />
        <p className="field-hint">{d.thirdPartyContent ? t.rightsYesWhy : t.rightsNoWhy}</p>
      </>
    ),
    "age-rating": (
      <>
        <p className="playwiz__text">{t.rating.lead}</p>
        <dl className="playwiz__answers">
          {r.answers.map((a) => (
            <div key={a.id}>
              <dt>{a.question}</dt>
              <dd>
                <b>{a.answer}</b>
                {a.why && <span className="field-hint">{a.why}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <p className="playwiz__text">
          <b>{t.rating.likely(r.likely)}</b>
        </p>
        <p className="figures playwiz__meta">{r.basis}</p>
        <Checkbox checked={p.ratingConfirmed} onChange={(on) => save({ ratingConfirmed: on })} wholeNote note={t.rating.confirmNote}>
          {t.rating.confirm}
        </Checkbox>
      </>
    ),
    privacy: (
      <>
        <Paste label={v.privacyUrl} value={privacyUrl} shown={privacyUrl ? figures(privacyUrl) : undefined} empty={t.noUrl} />
        <Checkbox checked={p.privacyConfirmed} onChange={(on) => save({ privacyConfirmed: on })} wholeNote note={t.dataConfirmNote}>
          {t.dataConfirm}
        </Checkbox>
      </>
    ),
    testflight: state.links.testflight ? (
      <ButtonLink href={state.links.testflight} newTab look="quiet" size="small">
        {appstore.build.openTestflight}
      </ButtonLink>
    ) : null,
    version: (
      <>
        {state.assets.icon && picked > 0 ? (
          <p className="playwiz__files">
            <ActionButton look="text" label={t.files} run={async () => saveFile(await api.appstore.zip(projectId))} />
          </p>
        ) : (
          <span className="field-hint">{t.noPictures}</span>
        )}
        <Paste label={v.promo} value={l.promo ?? d.promo} />
        <Paste label={v.description} value={l.description ?? d.description} shown={<span className="playwiz__clip">{l.description ?? d.description}</span>} />
        <Paste label={v.keywords} value={l.keywords ?? d.keywords} />
        <Paste label={v.support} value={l.supportUrl} shown={l.supportUrl ? figures(l.supportUrl) : undefined} empty={t.noUrl} />
        <Paste label={v.copyright} value={d.copyright} />
        <Paste label={v.build} value={build ? t.buildLine(build.version, build.buildNumber) : null} empty={t.noBuild} />
      </>
    ),
    review: (
      <>
        <Paste label={v.email} value={l.email} shown={l.email ? <Address value={l.email} /> : undefined} empty={t.noEmail} />
        <Paste label={v.notes} value={l.reviewNotes ?? d.reviewNotes} shown={<span className="playwiz__clip">{l.reviewNotes ?? d.reviewNotes}</span>} />
      </>
    ),
  };

  return (
    <>
      <section className="playwiz__part" aria-labelledby="as-check">
        <h3 id="as-check" className="playwiz__h3">
          {t.checkTitle}
        </h3>
        <p className="field-hint">{t.checkLead}</p>
        {fail + warn + todo === 0 ? <Callout mark="check">{t.allGood}</Callout> : <p className="playwiz__text playwiz__summary">{t.summary(fail, warn, todo)}</p>}
        {GROUPS.map((g) => {
          const lines = state.checks.filter((c) => c.group === g);
          if (!lines.length) return null;
          return (
            <div key={g} className="playwiz__part">
              <h4 className="playwiz__h4">{t.groups[g]}</h4>
              <CheckLines
                lines={lines.map((c) => ({
                  id: c.id,
                  status: c.status,
                  text: withAddresses(c.text),
                  action:
                    c.step && c.status !== "ok" && c.step !== "console" ? (
                      <TextButton onClick={() => go(c.step!)}>{c.status === "fail" ? appstore.fix(stepN(c.step)) : appstore.look(stepN(c.step))}</TextButton>
                    ) : undefined,
                }))}
              />
            </div>
          );
        })}
      </section>

      <section className="playwiz__part" aria-labelledby="as-parts">
        <h3 id="as-parts" className="playwiz__h3">
          {t.partsTitle}
        </h3>
        <p className="field-hint">{t.moves}</p>
        <ButtonLink href={state.links.app ?? appstore.ascAppsHref} newTab look="quiet" size="small">
          {appstore.openAsc}
        </ButtonLink>
        <p className="figures playwiz__meta" role="status">
          {t.progress(ticked, CONSOLE_ORDER.length)}
        </p>
        <ol className="playwiz__console">
          {CONSOLE_ORDER.map((id) => {
            const s = t.steps[id];
            const isDone = done.has(id);
            return (
              <li key={id} className="playwiz__cstep" data-done={isDone || undefined}>
                <h4 className="playwiz__h3">{s.title}</h4>
                <p className="playwiz__where">{s.where}</p>
                <p className="playwiz__text">{withAddresses(s.text)}</p>
                {extra[id]}
                <Checkbox size="small" checked={isDone} onChange={(on) => tick(id, on)} className="playwiz__tick">
                  {t.tick}
                  <span className="sr-only">: {s.title}</span>
                </Checkbox>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
