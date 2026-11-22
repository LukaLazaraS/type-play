"use client";

import { useState } from "react";
import type { PlayCheckItem, PlayState, PlayStepId } from "@typeplay/shared";
import { Callout } from "@/components/ui/Callout";
import { Checkbox } from "@/components/ui/Checkbox";
import { CheckLines } from "@/components/ui/CheckLines";
import { TextField } from "@/components/ui/Field";
import { TextButton } from "@/components/ui/TextButton";
import { withAddresses } from "@/components/ui/Address";
import { play } from "@/content/play";
import type { Save } from "./usePlaySave";

const GROUPS: PlayCheckItem["group"][] = ["file", "listing", "declarations"];

/** Step 6: the pre-upload check by group, each line with the step that fixes it; the suggested content-rating answers to
 * confirm; the build number already on Play. */
export function CheckStep({ state, save, go }: { state: PlayState; save: Save; go: (step: PlayStepId) => void }) {
  const t = play.check;
  const count = (s: PlayCheckItem["status"]) => state.checks.filter((c) => c.status === s).length;
  const [fail, warn, todo] = [count("fail"), count("warn"), count("todo")];
  const r = state.rating;

  const saved = state.progress.uploadedVersionCode;
  const [typed, setTyped] = useState(saved === null ? "" : String(saved));
  const [seen, setSeen] = useState(saved);
  const [bad, setBad] = useState(false);
  if (saved !== seen) {
    setSeen(saved);
    if (String(saved ?? "") !== typed.trim()) setTyped(saved === null ? "" : String(saved));
  }
  const commit = (v: string) => {
    const s = v.trim();
    if (!s) return save({ uploadedVersionCode: null });
    if (!/^\d{1,9}$/.test(s)) return setBad(true);
    setBad(false);
    if (Number(s) !== saved) save({ uploadedVersionCode: Number(s) });
  };

  return (
    <>
      {fail + warn + todo === 0 ? <Callout mark="check">{t.allGood}</Callout> : <p className="playwiz__text playwiz__summary">{t.summary(fail, warn, todo)}</p>}

      {GROUPS.map((g) => {
        const lines = state.checks.filter((c) => c.group === g);
        if (!lines.length) return null;
        return (
          <section key={g} className="playwiz__part" aria-labelledby={`play-check-${g}`}>
            <h3 id={`play-check-${g}`} className="playwiz__h3">
              {t.groups[g]}
            </h3>
            <CheckLines
              lines={lines.map((c) => ({
                id: c.id,
                status: c.status,
                text: withAddresses(c.text),
                action:
                  c.step && c.status !== "ok" && c.step !== "check" ? (
                    <TextButton onClick={() => go(c.step!)}>{c.status === "fail" ? t.fix(play.steps[c.step].short) : t.look(play.steps[c.step].short)}</TextButton>
                  ) : undefined,
              }))}
            />
          </section>
        );
      })}

      <div className="ident__field playwiz__number">
        <TextField
          id="play-uploaded"
          label={t.uploaded.label}
          hint={t.uploaded.hint}
          error={bad ? t.uploaded.bad : null}
          value={typed}
          inputMode="numeric"
          autoComplete="off"
          maxLength={9}
          onChange={(e) => {
            setTyped(e.target.value);
            if (/^\d{0,9}$/.test(e.target.value.trim())) setBad(false);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
        />
      </div>

      <section className="playwiz__part" aria-labelledby="play-rating">
        <h3 id="play-rating" className="playwiz__h3">
          {t.rating.title}
        </h3>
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
        <Checkbox checked={state.progress.ratingConfirmed} onChange={(on) => save({ ratingConfirmed: on })} wholeNote note={t.rating.confirmNote}>
          {t.rating.confirm}
        </Checkbox>
      </section>

      <section className="playwiz__part" aria-labelledby="play-audience">
        <h3 id="play-audience" className="playwiz__h3">
          {t.audience.title}
        </h3>
        <p className="playwiz__text">{t.audience.text}</p>
      </section>
      <section className="playwiz__part" aria-labelledby="play-data">
        <h3 id="play-data" className="playwiz__h3">
          {t.dataSafety.title}
        </h3>
        <p className="playwiz__text">{t.dataSafety.text}</p>
      </section>
    </>
  );
}
