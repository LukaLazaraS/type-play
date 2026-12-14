"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check } from "@phosphor-icons/react";
import type { AndroidBuild, AndroidState, PlayProgress, PlayState, PlayStepId, PlayStepStatus, Project, RunEvent } from "@typeplay/shared";
import { LiveStatus } from "@/components/app/LiveStatus";
import { AabStep } from "@/components/app/play/AabStep";
import { AccountStep } from "@/components/app/play/AccountStep";
import { CheckStep } from "@/components/app/play/CheckStep";
import { ConsoleStep } from "@/components/app/play/ConsoleStep";
import { KeyStep } from "@/components/app/play/KeyStep";
import { PicturesStep, pickedShots } from "@/components/app/play/PicturesStep";
import { TextStep } from "@/components/app/play/TextStep";
import { usePlaySave } from "@/components/app/play/usePlaySave";
import { SignIn } from "@/components/app/SignIn";
import { useNow } from "@/components/app/useNow";
import { useOpenStep } from "@/components/app/useOpenStep";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card } from "@/components/ui/Card";
import { PageWidget } from "@/components/ui/PageWidget";
import { StepList } from "@/components/ui/StepList";
import { play, STEP_ORDER } from "@/content/play";
import { api, ApiFailure, watchProject, type StreamState } from "@/lib/api";
import { signOut, useSession } from "@/lib/session";

type Fatal = { code: ApiFailure["code"] | "server_error"; status: number; message: string };
const fatalOf = (e: unknown): Fatal => ({
  code: e instanceof ApiFailure ? e.code : "server_error",
  status: e instanceof ApiFailure ? e.status : 0,
  message: e instanceof Error ? e.message : String(e),
});
const ACTIVE = ["queued", "running", "signing"];
const isStep = (s: string | null): s is PlayStepId => !!s && (STEP_ORDER as string[]).includes(s);
const NO_ACCOUNT: PlayProgress["account"] = { kind: null, madeAfterRule: null, ready: false };

/** An Android build of the game, folded into the wizard's state: the AAB of the version playing now. */
function withBuild(s: PlayState, b: AndroidBuild): PlayState {
  if (b.format !== "aab") return s;
  if (s.aab?.id === b.id || b.versionN === s.currentVersion) return { ...s, aab: b };
  return s;
}

/** /games/<id>/android/play: the Google Play wizard. Signed out: sign in; Free: the plan panel and what it makes; no
 * toolchain: the off line; no game yet: back to it; then seven steps, one open at a time (?step=<id>). */
export function PlayClient() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const signedIn = session.status === "in";
  const me = signedIn ? session.me : null;
  const [project, setProject] = useState<Project | null>(null);
  const [droid, setDroid] = useState<AndroidState | null>(null);
  const [state, setState] = useState<PlayState | null>(null);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [stream, setStream] = useState<StreamState>("connecting");
  const streamRef = useRef<StreamState>("connecting");
  const [watchKey, setWatchKey] = useState(0);
  // The account answers given before Android is set up: saved with the first state.
  const [pre, setPre] = useState(NO_ACCOUNT);
  const waitingRef = useRef<() => boolean>(() => false);

  const paid = !!me && me.plan !== "free";
  const ready = paid && !!droid?.enabled && !!droid.app;
  const reload = useCallback(async () => {
    try {
      const next = await api.play.state(id);
      // A change still on its way stays as typed; the rest (steps, checks, pictures) is the API's.
      setState((s) => (s && waitingRef.current() ? { ...next, progress: s.progress } : next));
    } catch (e) {
      setFatal(fatalOf(e));
    }
  }, [id]);
  const saver = usePlaySave(id, ready && !!state, setState, reload);
  useEffect(() => {
    waitingRef.current = saver.waiting;
  }, [saver.waiting]);

  const onEvent = useCallback(
    (e: RunEvent) => {
      switch (e.type) {
        case "snapshot":
          setProject(e.project);
          break;
        case "done":
        case "failed":
          setProject((p) => (p ? { ...p, ...e.project, currentVersion: e.type === "done" && e.version ? e.version.n : p.currentVersion } : p));
          // A new version: the app file and the pictures may be of an older one now.
          if (e.type === "done" && e.version) void reload();
          break;
        case "android": {
          const b = e.build;
          setState((s) => (s ? withBuild(s, b) : s));
          setProject((p) => (p ? { ...p, status: b.status === "running" || b.status === "signing" ? "exporting" : p.status === "exporting" ? "idle" : p.status } : p));
          if (!ACTIVE.includes(b.status)) void reload();
          break;
        }
        case "play":
          void reload();
          break;
      }
    },
    [reload],
  );
  const onStream = useCallback(
    (s: StreamState) => {
      if (s === "retrying" && streamRef.current === "live") void reload();
      streamRef.current = s;
      setStream(s);
    },
    [reload],
  );

  useEffect(() => {
    if (!signedIn || !id) return;
    let live = true;
    Promise.all([api.project(id), api.android.state(id)])
      .then(async ([p, a]) => {
        if (!live) return;
        setProject((now) => now ?? p);
        setDroid(a);
        if (me?.plan !== "free" && a.enabled && a.app) {
          const s = await api.play.state(id);
          if (live) setState(s);
        }
      })
      .catch((e: unknown) => live && setFatal(fatalOf(e)));
    const stop = watchProject(id, onEvent, onStream, (e) => setFatal(fatalOf(e)));
    return () => {
      live = false;
      stop();
    };
  }, [signedIn, id, me?.plan, onEvent, onStream, watchKey]);
  useEffect(() => {
    if (fatal?.code === "unauthorized" && fatal.status === 401) void signOut();
  }, [fatal]);

  const now = useNow(!!state, 60_000);
  const firstOpen = state ? (state.steps.find((s) => s.status !== "done")?.id ?? "console") : null;
  const step: PlayStepId = useOpenStep(`/games/${id}/android/play`, isStep, firstOpen, "account");

  // The keyboard and the screen go to the open step's heading when the step changes (not on the first load).
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const h = heading.current;
    if (!h) return;
    h.focus({ preventScroll: true });
    // At once, not smooth (emil-design-eng: the new step's words gliding past say nothing, and Next is often a key), and
    // only when the heading is above the screen or low on it: a heading already in view stays where it is.
    const top = h.getBoundingClientRect().top;
    if (top < 0 || top > innerHeight * 0.5) h.scrollIntoView({ block: "start" });
  }, [step]);
  const go = useCallback(
    (to: PlayStepId) => {
      void saver.flush();
      moved.current = true;
      router.push(`/games/${id}/android/play?step=${to}`, { scroll: false });
    },
    [router, id, saver],
  );

  // One line for a screen reader when a step turns done or needs a look while the page is open.
  const [said, setSaid] = useState("");
  const before = useRef<Map<PlayStepId, PlayStepStatus> | null>(null);
  useEffect(() => {
    if (!state) return;
    const was = before.current;
    before.current = new Map(state.steps.map((s) => [s.id, s.status]));
    if (!was) return;
    const changed = state.steps.find((s) => s.status !== "todo" && was.get(s.id) !== s.status);
    if (changed) setSaid(changed.status === "done" ? play.said.done(play.steps[changed.id].title) : play.said.attention(play.steps[changed.id].title));
  }, [state]);

  if (session.status === "loading") return <main className="droid playwiz" data-app aria-busy="true" />;
  if (session.status === "out") {
    return (
      <PageWidget title={play.title} lead={play.signIn}>
        <SignIn next={`/games/${id}/android/play`} />
      </PageWidget>
    );
  }
  if (fatal && (!project || !droid || (ready && !state))) {
    return (
      <PageWidget title={play.cantOpen} lead={fatal.message} leadRole="alert">
        <ButtonLink href="/games">{play.yourGames}</ButtonLink>
      </PageWidget>
    );
  }
  if (!project || !droid || !me || (ready && !state)) {
    return (
      <main className="droid playwiz" data-app aria-busy="true">
        <p className="mine__lead">{play.opening}</p>
      </main>
    );
  }

  const back = `/games/${id}/android`;
  const head = (
    <header className="droid__head">
      <h1 className="title mine__title droid__title">{play.title}</h1>
      <p className="mine__lead">{play.lead}</p>
      <Link href={back} className="droid__back">
        <ArrowLeft size={16} weight="bold" aria-hidden="true" />
        {play.back}
      </Link>
    </header>
  );
  const title = <title>{play.documentTitle(project.name)}</title>;

  if (!me.features?.android || !droid.enabled) {
    return (
      <main className="droid playwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{play.off}</p>
          <ButtonLink href={`/games/${id}`} look="quiet">
            {play.noGame.action}
          </ButtonLink>
        </Card>
      </main>
    );
  }
  if (!paid) {
    return (
      <main className="droid playwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel" data-panel="plan">
          <h2 className="title droid__h2">{play.plan.title}</h2>
          <p className="acct__note">{play.plan.text}</p>
          <ul className="playwiz__makes">
            {play.plan.makes.map((line) => (
              <li key={line}>
                <Check size={18} weight="bold" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
          <div className="acct__buttons">
            <ButtonLink href={play.plan.href}>{play.plan.action}</ButtonLink>
            <ButtonLink href={`/games/${id}`} look="quiet">
              {play.noGame.action}
            </ButtonLink>
          </div>
        </Card>
      </main>
    );
  }
  if (!project.buildId) {
    return (
      <main className="droid playwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{play.noGame.text}</p>
          <ButtonLink href={`/games/${id}`}>{play.noGame.action}</ButtonLink>
        </Card>
      </main>
    );
  }

  const statusOf = (s: PlayStepId): PlayStepStatus => state?.steps.find((x) => x.id === s)?.status ?? "todo";
  const index = STEP_ORDER.indexOf(step);
  const status = statusOf(step);
  const doneCount = STEP_ORDER.filter((s) => statusOf(s) === "done").length;
  const prev = index > 0 ? STEP_ORDER[index - 1] : null;
  const next = index < STEP_ORDER.length - 1 ? STEP_ORDER[index + 1] : null;
  const nextHot = step === "text" || step === "check" || (status === "done" && step !== "aab");

  const needsSetup = (
    <div className="playwiz__part">
      <p className="playwiz__text">{play.needsSetup.text}</p>
      <Button onClick={() => go("key")}>{play.needsSetup.action}</Button>
    </div>
  );
  let body;
  if (step === "account") {
    body = <AccountStep account={state ? state.progress.account : pre} onChange={(a) => (state ? saver.save({ account: a }) : setPre((p) => ({ ...p, ...a })))} />;
  } else if (step === "key") {
    body = (
      <KeyStep
        project={project}
        state={state}
        onSetUp={(a) => {
          setDroid(a);
          // The answers given before setup go with the first state.
          const first = pre.kind !== null || pre.madeAfterRule !== null || pre.ready ? api.play.update(id, { account: pre }) : api.play.state(id);
          first.then(setState, (e: unknown) => setFatal(fatalOf(e)));
        }}
        onKeyDownloaded={() => void reload()}
      />
    );
  } else if (!state) {
    body = needsSetup;
  } else if (step === "aab") {
    body = <AabStep project={project} state={state} now={now} onBuild={(b) => setState((s) => (s ? withBuild(s, b) : s))} />;
  } else if (step === "pictures") {
    body = <PicturesStep state={state} projectId={id} gameIcon={!!project.icon} save={saver.save} onState={setState} />;
  } else if (step === "text") {
    body = <TextStep state={state} save={saver.save} />;
  } else if (step === "check") {
    body = <CheckStep state={state} save={saver.save} go={go} />;
  } else {
    body = <ConsoleStep project={project} state={state} save={saver.save} now={now} picked={pickedShots(state).length} />;
  }

  return (
    <main className="droid playwiz" data-app>
      {title}
      {head}
      <LiveStatus
        fatal={fatal}
        stream={stream}
        onRetry={() => {
          setFatal(null);
          setWatchKey((k) => k + 1);
        }}
        className="droid__offline"
      />
      <div className="playwiz__grid">
        <Card className="playwiz__steps">
          <p className="figures playwiz__done">{play.entry.count(doneCount)}</p>
          <StepList
            label={play.stepsLabel}
            current={step}
            words={{ ...play.status, step: play.stepWord }}
            onPick={go}
            steps={STEP_ORDER.map((s) => ({ id: s, title: play.steps[s].title, status: statusOf(s), href: `/games/${id}/android/play?step=${s}` }))}
          />
        </Card>
        <Card className="playwiz__step" aria-labelledby="play-step-title" data-step={step}>
          <h2 id="play-step-title" ref={heading} tabIndex={-1} className="title playwiz__h2">
            {play.steps[step].title}
          </h2>
          <p className="figures playwiz__of">
            {play.stepOf(index + 1)}
            {status !== "todo" && ` · ${play.status[status]}`}
          </p>
          <p className="acct__note playwiz__lead">{play.steps[step].lead}</p>
          {body}
          <p className="figures playwiz__saved" role="status">
            {saver.saving === "saving" ? play.saving : saver.saving === "saved" ? play.saved : ""}
          </p>
          {saver.saving === "failed" && saver.error && <p className="field-hint">{play.notSaved}</p>}
          <nav className="playwiz__pager" aria-label={play.stepsLabel}>
            {prev && (
              <Button look="quiet" onClick={() => go(prev)}>
                {play.nav.back}
              </Button>
            )}
            {next ? (
              <Button look={nextHot ? "hot" : "quiet"} onClick={() => go(next)}>
                {play.nav.nextTo(play.steps[next].title)}
              </Button>
            ) : (
              <ButtonLink href={back} look="quiet">
                {play.nav.last}
              </ButtonLink>
            )}
          </nav>
        </Card>
      </div>
      <p className="sr-only" role="status">
        {said}
      </p>
    </main>
  );
}
