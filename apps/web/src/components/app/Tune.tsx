"use client";

import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ArrowCounterClockwise, ChatCircleText, X } from "@phosphor-icons/react";
import type { Project, Tunable, TuningView } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { IconButton } from "@/components/ui/IconButton";
import { InkPill } from "@/components/ui/InkPill";
import { NumberBox } from "@/components/ui/NumberBox";
import { Pulse } from "@/components/ui/Pulse";
import { Slider } from "@/components/ui/Slider";
import { TextButton } from "@/components/ui/TextButton";
import { early, tune as t } from "@/content/app";
import { api, ApiFailure } from "@/lib/api";
import { useSession } from "@/lib/session";
import { isEarly } from "@/lib/versions";
import { charsOf, clampValue, formatValue, keepTried, readTried, sayNumber, triedKey, tuneParam, unitWords, valueText, withUnit } from "@/lib/tune";

type Values = Record<string, number>;
type Loaded = { status: "loading" } | { status: "failed"; message: string; busy: boolean } | { status: "ready"; view: TuningView };

/** How long after the last release the game restarts with the numbers (a few quick taps restart it once). */
const SETTLE_MS = 300;

/** The numbers kept for a version: which build and version they belong to, and the Try again round. */
const keyOf = (p: Pick<Project, "buildId" | "currentVersion">, round: number) => `${p.buildId}/${p.currentVersion}/${round}`;

/** A draft with one number changed: clamped and snapped, and left out when it is the number the game already keeps. */
function withValue(draft: Values, tunables: Tunable[], name: string, x: number): Values {
  const tn = tunables.find((u) => u.name === name);
  if (!tn) return draft;
  const v = clampValue(tn, x);
  const next = { ...draft };
  if (v === tn.value) delete next[name];
  else next[name] = v;
  return next;
}

/** A draft for a new version's numbers: only names it still has, clamped to its ranges, and not what it already keeps. */
function fitTo(draft: Values, tunables: Tunable[]): Values {
  let next: Values = {};
  for (const [name, x] of Object.entries(draft)) next = withValue(next, tunables, name, x);
  return next;
}
const same = (a: Values, b: Values) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/**
 * The Tune panel's state, kept by the stage (it outlives the panel: closing it keeps the numbers being tried playing).
 * `draft`: what the panel shows that differs from the kept numbers, at every move; `applied`: what the game frame plays,
 * SETTLE_MS after the last release, so a drag restarts the game once, when it ends. Nothing is asked of the API until the
 * panel is first opened; from then on the numbers follow the game's current version.
 */
export function useTune(project: Project, open: boolean, onProject: (p: Project) => void) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const [round, setRound] = useState(0);
  // While a build, a change waiting its turn or an Android build holds the game, its numbers aren't asked for (the API
  // answers busy): the last ones read stay in view, off, and are asked again once it is free.
  const held = project.status === "running" || project.status === "queued" || project.status === "exporting";
  const key = project.buildId && !held ? keyOf(project, round) : null;
  const [shown, setShown] = useState<{ key: string; state: Loaded } | null>(null);
  // The last numbers read: shown, with the controls off, while a new version's are on their way (no flash of "Reading…").
  const [last, setLast] = useState<TuningView | null>(null);
  const [draft, setDraftState] = useState<Values>({});
  const draftRef = useRef<Values>({});
  const [applied, setApplied] = useState<Values>({});
  const timer = useRef(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The last Keep's line ("Kept as version 6. No credits used."), until the numbers move again.
  const [kept, setKept] = useState<string | null>(null);
  const [dropped, setDropped] = useState(false);
  // A view the Keep's answer already brought: its key isn't asked again.
  const known = useRef<string | null>(null);

  // Numbers tried and not kept wait in this browser (lib/tune.ts `keepTried`): once the player and the version are known,
  // the ones tried on this version come back, in the panel and in the game frame (they play when the game starts; nothing
  // restarts by itself). Then every change of them is written there; Keep and Undo leave none, so the entry goes.
  const session = useSession();
  const userId = session.status === "in" ? (session.me?.id ?? null) : null;
  const store = userId ? triedKey(userId, project.id) : null;
  const stamp = project.buildId && project.currentVersion !== null ? `${project.currentVersion}/${project.buildId}` : null;
  const [restored, setRestored] = useState(false);
  const [fromStore, setFromStore] = useState(false);
  if (!restored && store && stamp) {
    setRestored(true);
    const saved = readTried(store, stamp);
    if (saved) {
      setOpened(true); // their ranges are read, so a new version fits them as it fits any numbers being tried
      setDraftState(saved);
      setApplied(saved);
      setFromStore(true);
    }
  }
  // The handlers read the numbers shown from the ref (put() sets both); a restore sets only the state.
  useLayoutEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    if (restored && store && stamp) keepTried(store, stamp, draft);
  }, [restored, store, stamp, draft]);

  const put = (next: Values) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const settle = (next: Values, now = false) => {
    window.clearTimeout(timer.current);
    if (now) setApplied(next);
    else timer.current = window.setTimeout(() => setApplied(next), SETTLE_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!opened || !key) return;
    if (known.current === key) return;
    let live = true;
    api.tuning
      .get(project.id)
      .then((view) => {
        if (!live) return;
        setShown({ key, state: { status: "ready", view } });
        setLast(view);
        // A new version (an AI change, a restore): the numbers being tried that it still has, in its ranges.
        const next = fitTo(draftRef.current, view.tunables);
        if (!same(next, draftRef.current)) {
          if (Object.keys(draftRef.current).some((n) => !view.tunables.some((u) => u.name === n))) setDropped(true);
          put(next);
        }
        setApplied((a) => {
          const fitted = fitTo(a, view.tunables);
          return same(fitted, a) ? a : fitted;
        });
      })
      .catch(
        (e: unknown) =>
          live && setShown({ key, state: { status: "failed", message: e instanceof Error ? e.message : String(e), busy: e instanceof ApiFailure && e.code === "busy" } }),
      );
    return () => {
      live = false;
    };
  }, [opened, key, project.id]);

  const [status, setStatus] = useState(project.status);
  if (project.status !== status) {
    setStatus(project.status);
    setError(null);
  }

  const own = key && shown?.key === key ? shown.state : null;
  const state: Loaded | null = own ?? (last ? { status: "ready", view: last } : key ? { status: "loading" } : null);
  const fresh = !!key && shown?.key === key;
  const view = state?.status === "ready" ? state.view : null;
  const tunables = view?.tunables ?? [];

  const moved = () => {
    setKept(null);
    setError(null);
    setDropped(false);
    setFromStore(false);
  };
  /** A move of the slider: shown at once; the game restarts once it is let go. */
  const set = (name: string, x: number) => {
    moved();
    put(withValue(draftRef.current, tunables, name, x));
  };
  /** A number let go of, typed in, or reset: the game restarts with it shortly. */
  const commit = (name: string, x: number) => {
    moved();
    const next = withValue(draftRef.current, tunables, name, x);
    put(next);
    settle(next);
  };
  const resetAll = () => {
    moved();
    let next: Values = {};
    for (const tn of tunables) next = withValue(next, tunables, tn.name, tn.default);
    put(next);
    settle(next);
  };
  const undo = () => {
    moved();
    put({});
    settle({});
  };
  /** The panel closes: the numbers being tried play at once (a drag let go of just now doesn't wait). */
  const flush = () => {
    if (!same(applied, draftRef.current)) settle(draftRef.current, true);
  };
  const keep = async () => {
    const values = draftRef.current;
    if (!Object.keys(values).length || saving) return;
    setSaving(true);
    setError(null);
    setFromStore(false);
    try {
      const r = await api.tuning.keep(project.id, values);
      const k = r.project.buildId ? keyOf(r.project, round) : null;
      if (k) {
        known.current = k;
        setShown({ key: k, state: { status: "ready", view: r.tuning } });
      }
      setLast(r.tuning);
      put({});
      settle({}, true);
      const n = r.project.currentVersion;
      setKept(n !== null && n !== project.currentVersion ? t.kept(n) : t.nothingNew);
      onProject(r.project);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return {
    state,
    /** The numbers are this version's (a new version's are on their way otherwise). */
    fresh,
    tunables,
    draft,
    /** For the game frame: the numbers to play that differ from the kept ones (play.html `tune`), or undefined. */
    param: tuneParam(applied),
    /** `param` is the numbers brought back from this browser at load: the frame plays them, without a restart of its own. */
    fromStore,
    unkept: Object.keys(draft).length > 0,
    saving,
    error,
    kept,
    dropped,
    set,
    commit,
    resetAll,
    undo,
    keep,
    flush,
    retry: () => {
      setShown(null);
      setLast(null);
      setRound((r) => r + 1);
    },
  };
}

export type TuneState = ReturnType<typeof useTune>;

/** Why the numbers can't change right now (one plain line), or null. */
export function tuneBusy(project: Project, saving: boolean): string | null {
  if (saving) return t.busy.saving;
  if (project.status === "running") return isEarly(project) ? early.tune : t.busy.running;
  if (project.status === "queued") return t.busy.queued;
  if (project.status === "exporting") return t.busy.exporting;
  return null;
}

/**
 * The Tune panel (2026-11-22): the game's numbers as sliders beside the game (a computer, a phone held sideways) or under
 * it (a phone upright), on the ink stage. Each number: its words, the number typed or slid, its unit, a reset to the AI's
 * number when it differs, the ones not kept yet marked. Reset all, Undo changes, Keep these numbers (a new version, no
 * AI, no credits). Escape closes it.
 */
export function TunePanel({
  tune,
  project,
  restarting,
  onClose,
  onAsk,
  headingRef,
}: {
  tune: TuneState;
  project: Project;
  /** The game is restarting with the numbers just tried (said to screen readers; the frame's pill shows it). */
  restarting: boolean;
  onClose: () => void;
  /** Puts a sentence into the chat's box (the empty panel's one tap); a phone goes to the Chat tab. */
  onAsk: (text: string) => void;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const busy = tuneBusy(project, tune.saving);
  const off = !!busy || !tune.fresh;
  // The row whose typed number was outside its range or between its steps: its range under it, until the next move or
  // a keep.
  const [clamped, setClamped] = useState<string | null>(null);
  const [keptLine, setKeptLine] = useState(tune.kept);
  if (tune.kept !== keptLine) {
    setKeptLine(tune.kept);
    if (tune.kept) setClamped(null);
  }
  // Said to screen readers: "Restarting…", then "restarted" once the game is back.
  const [wasRestarting, setWasRestarting] = useState(restarting);
  const [said, setSaid] = useState("");
  if (restarting !== wasRestarting) {
    setWasRestarting(restarting);
    setSaid(restarting ? t.restarting : t.restarted);
  }
  const { state, tunables, draft } = tune;
  // Reset all (the AI's numbers) only while it does something Undo (the kept ones) doesn't: some kept number is the
  // player's own, and the numbers shown aren't all the AI's already.
  const offDefault =
    tunables.some((tn) => tn.value !== tn.default) && tunables.some((tn) => (draft[tn.name] ?? tn.value) !== tn.default);

  return (
    <section
      id="ws-tune"
      className="tune"
      aria-labelledby="tune-title"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <header className="tune__head">
        <h2 id="tune-title" ref={headingRef} tabIndex={-1} className="tune__title">
          {t.title}
        </h2>
        {offDefault && (
          <TextButton look="sky" className="tune__resetall" disabled={off} title={t.resetAllHint} onClick={tune.resetAll}>
            <ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" />
            {t.resetAll}
          </TextButton>
        )}
        <IconButton label={t.close} className="tune__close" onClick={onClose}>
          <X size={18} weight="bold" aria-hidden="true" />
        </IconButton>
      </header>

      {busy && !tune.saving && (
        <p className="tune__busy" role="status">
          <Pulse />
          <span>{busy}</span>
        </p>
      )}

      {state?.status === "loading" && (
        <p className="tune__note" role="status">
          <Pulse />
          {t.loading}
        </p>
      )}
      {state?.status === "failed" && (
        <div className="tune__state">
          <ErrorLine tone="sky">{state.busy ? state.message : `${t.failed} ${state.message}`}</ErrorLine>
          <TextButton look="sky" onClick={tune.retry}>
            {t.retry}
          </TextButton>
        </div>
      )}
      {state?.status === "ready" && tunables.length === 0 && (
        <div className="tune__state">
          <p className="tune__line">{t.emptyTitle}</p>
          <p className="tune__note">{t.emptyNote}</p>
          <Button size="small" className="tune__ask" onClick={() => onAsk(t.emptyAsk)}>
            <ChatCircleText size={18} weight="bold" aria-hidden="true" />
            {t.emptyButton}
          </Button>
        </div>
      )}
      {state?.status === "ready" && tunables.length > 0 && (
        <>
          <p className="tune__lead">{t.lead}</p>
          {tune.dropped && (
            <Callout tone="sky" className="tune__dropped">
              {t.dropped}
            </Callout>
          )}
          <ul className="tune__rows">
            {tunables.map((tn) => {
              const value = draft[tn.name] ?? tn.value;
              const changed = tn.name in draft;
              const differs = value !== tn.default;
              const labelId = `tune-${tn.name}-label`;
              const hintId = `tune-${tn.name}-range`;
              return (
                <li key={tn.name} className="tune__row" data-changed={changed || undefined}>
                  <div className="tune__top">
                    <span id={labelId} className="tune__label">
                      {changed && <span className="tune__dot" aria-hidden="true" />}
                      {tn.label}
                      {changed && <span className="sr-only">, {t.changed}</span>}
                    </span>
                    <span className="tune__value">
                      <NumberBox
                        id={`tune-${tn.name}-number`}
                        value={value}
                        format={(x) => formatValue(tn, x)}
                        unit={tn.unit || undefined}
                        chars={charsOf(tn)}
                        step={tn.step}
                        signed={tn.min < 0}
                        label={t.number(tn.label, unitWords(tn))}
                        describedBy={clamped === tn.name ? hintId : undefined}
                        disabled={off}
                        onCommit={(x) => {
                          setClamped(clampValue(tn, x) !== x ? tn.name : null);
                          tune.commit(tn.name, x);
                        }}
                      />
                      <IconButton
                        label={t.reset(tn.label, withUnit(tn, sayNumber(tn.default)))}
                        className="tune__reset"
                        data-off={!differs || undefined}
                        disabled={off}
                        onClick={() => {
                          setClamped(null);
                          tune.commit(tn.name, tn.default);
                        }}
                      >
                        <ArrowCounterClockwise size={18} weight="bold" aria-hidden="true" />
                      </IconButton>
                    </span>
                  </div>
                  <Slider
                    id={`tune-${tn.name}`}
                    value={value}
                    min={tn.min}
                    max={tn.max}
                    step={tn.step}
                    mark={tn.default}
                    valueText={valueText(tn, value)}
                    labelledBy={labelId}
                    describedBy={clamped === tn.name ? hintId : undefined}
                    disabled={off}
                    onInput={(x) => {
                      setClamped(null);
                      tune.set(tn.name, x);
                    }}
                    onCommit={(x) => tune.commit(tn.name, x)}
                  />
                  {clamped === tn.name && (
                    <p id={hintId} className="tune__range">
                      {t.between(withUnit(tn, sayNumber(tn.min)), withUnit(tn, sayNumber(tn.max)), sayNumber(tn.step))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <footer className="tune__foot">
            {tune.error && <ErrorLine tone="sky">{tune.error}</ErrorLine>}
            {tune.kept && !tune.unkept && (
              <Callout tone="sky" mark="check" role="status" className="tune__kept">
                {tune.kept}
              </Callout>
            )}
            {tune.unkept && (
              <>
                <div className="tune__actions">
                  <Button size="small" busy={tune.saving} busyLabel={t.keeping} aria-disabled={(!!busy && !tune.saving) || !tune.fresh || undefined} onClick={() => void tune.keep()}>
                    {t.keep}
                  </Button>
                  <InkPill size="small" className="tune__undo" disabled={off} onClick={tune.undo}>
                    <span className="tune__undo-long">{t.undo}</span>
                    <span className="tune__undo-short">{t.undoShort}</span>
                  </InkPill>
                </div>
                {/* Said where Keep is (with nothing to keep the lead says it); while it saves, the wait, in the same place. */}
                <p className="tune__free" role={tune.saving ? "status" : undefined}>
                  {tune.saving ? t.busy.saving : t.free}
                </p>
              </>
            )}
          </footer>
        </>
      )}
      <p className="sr-only" role="status">
        {said}
      </p>
    </section>
  );
}
