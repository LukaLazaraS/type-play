"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check } from "@phosphor-icons/react";
import type { AppStoreState, AppStoreStepId, IosAccountState, IosBuild, IosState, PlayStepStatus, Project, RunEvent } from "@typeplay/shared";
import { AccountStep } from "@/components/app/appstore/AccountStep";
import { AppStep } from "@/components/app/appstore/AppStep";
import { BuildStep, buildActs } from "@/components/app/appstore/BuildStep";
import { CodemagicStep } from "@/components/app/appstore/CodemagicStep";
import { ConsoleStep } from "@/components/app/appstore/ConsoleStep";
import { KeyStep } from "@/components/app/appstore/KeyStep";
import { ListingPictures } from "@/components/app/appstore/ListingPictures";
import { ListingTexts } from "@/components/app/appstore/ListingTexts";
import { useAppStoreSave } from "@/components/app/appstore/useAppStoreSave";
import { LiveStatus } from "@/components/app/LiveStatus";
import { SignIn } from "@/components/app/SignIn";
import { useNow } from "@/components/app/useNow";
import { useOpenStep } from "@/components/app/useOpenStep";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card } from "@/components/ui/Card";
import { PageWidget } from "@/components/ui/PageWidget";
import { StepList } from "@/components/ui/StepList";
import { appstore, IOS_ACTIVE, STEP_ORDER } from "@/content/appstore";
import { api, ApiFailure, watchProject, type StreamState } from "@/lib/api";
import { signOut, useSession } from "@/lib/session";

type Fatal = { code: ApiFailure["code"] | "server_error"; status: number; message: string };
const fatalOf = (e: unknown): Fatal => ({
  code: e instanceof ApiFailure ? e.code : "server_error",
  status: e instanceof ApiFailure ? e.status : 0,
  message: e instanceof Error ? e.message : String(e),
});
const isStep = (s: string | null): s is AppStoreStepId => !!s && (STEP_ORDER as string[]).includes(s);

/** An iOS build of the game, folded into the wizard's state: the newest build of the version playing now. */
function withBuild(s: AppStoreState, b: IosBuild): AppStoreState {
  if (s.build?.id === b.id || b.versionN === s.currentVersion) return { ...s, build: b };
  return s;
}

/** The game's iOS identity, made with the API's defaults the first time the owner opens the guide (the bundle ID and the
 * name stay editable in step 4 until the first upload), so every answer is saved on the server from the first tick. */
async function ready(id: string): Promise<IosState> {
  const s = await api.ios.state(id);
  if (s.app) return s;
  try {
    return await api.ios.setup(id);
  } catch (e) {
    // Another tab set it up a moment ago.
    if (e instanceof ApiFailure && e.code === "busy") return api.ios.state(id);
    throw e;
  }
}

/** /games/<id>/ios: the App Store wizard. Signed out: sign in; the feature off on this server: the off line; Free: the
 * plan panel and what it does; no game yet: back to it; then seven steps, one open at a time (?step=<id>). */
export function IosClient() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const signedIn = session.status === "in";
  const me = signedIn ? session.me : null;
  const [project, setProject] = useState<Project | null>(null);
  const [state, setState] = useState<AppStoreState | null>(null);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [stream, setStream] = useState<StreamState>("connecting");
  const streamRef = useRef<StreamState>("connecting");
  const [watchKey, setWatchKey] = useState(0);
  const waitingRef = useRef<() => boolean>(() => false);

  const on = !!me?.features?.ios;
  const paid = !!me && me.plan !== "free";
  const open = on && paid;
  const reload = useCallback(async () => {
    try {
      const next = await api.appstore.state(id);
      setState((s) => (s && waitingRef.current() ? { ...next, progress: s.progress } : next));
    } catch (e) {
      setFatal(fatalOf(e));
    }
  }, [id]);
  const saver = useAppStoreSave(id, open && !!state, setState, reload);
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
          if (e.type === "done" && e.version) void reload();
          break;
        case "ios": {
          const b = e.build;
          setState((s) => (s ? withBuild(s, b) : s));
          if (!IOS_ACTIVE.includes(b.status)) void reload();
          break;
        }
        case "appstore":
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
    api
      .project(id)
      .then(async (p) => {
        if (!live) return;
        setProject((now) => now ?? p);
        if (!open || !p.buildId) return;
        await ready(id);
        const s = await api.appstore.state(id);
        if (live) setState(s);
      })
      .catch((e: unknown) => live && setFatal(fatalOf(e)));
    const stop = open ? watchProject(id, onEvent, onStream, (e) => setFatal(fatalOf(e))) : () => {};
    return () => {
      live = false;
      stop();
    };
  }, [signedIn, id, open, onEvent, onStream, watchKey]);
  useEffect(() => {
    if (fatal?.code === "unauthorized" && fatal.status === 401) void signOut();
  }, [fatal]);

  const now = useNow(!!state, 30_000);
  const firstOpen = state ? (state.steps.find((s) => s.status !== "done")?.id ?? "console") : null;
  const step: AppStoreStepId = useOpenStep(`/games/${id}/ios`, isStep, firstOpen, "account");

  // The keyboard and the screen go to the open step's heading when the step changes (not on the first load).
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const h = heading.current;
    if (!h) return;
    h.focus({ preventScroll: true });
    const top = h.getBoundingClientRect().top;
    if (top < 0 || top > innerHeight * 0.5) h.scrollIntoView({ block: "start" });
  }, [step]);
  const go = useCallback(
    (to: AppStoreStepId) => {
      void saver.flush();
      moved.current = true;
      router.push(`/games/${id}/ios?step=${to}`, { scroll: false });
    },
    [router, id, saver],
  );

  // One line for a screen reader when a step turns done or needs a look while the page is open.
  const [said, setSaid] = useState("");
  const before = useRef<Map<AppStoreStepId, PlayStepStatus> | null>(null);
  useEffect(() => {
    if (!state) return;
    const was = before.current;
    before.current = new Map(state.steps.map((s) => [s.id, s.status]));
    if (!was) return;
    const changed = state.steps.find((s) => s.status !== "todo" && was.get(s.id) !== s.status);
    if (changed) setSaid(changed.status === "done" ? appstore.said.done(appstore.steps[changed.id].title) : appstore.said.attention(appstore.steps[changed.id].title));
  }, [state]);

  // A key, a token or the game's identity changed: the answer shows at once, the steps and checks are read again.
  const onAccount = useCallback(
    (a: IosAccountState) => {
      setState((s) => (s ? { ...s, account: a } : s));
      void reload();
    },
    [reload],
  );
  const onIos = useCallback(
    (i: IosState) => {
      setState((s) => (s ? { ...s, account: i.account, app: i.app ?? s.app } : s));
      void reload();
    },
    [reload],
  );

  if (session.status === "loading") return <main className="droid playwiz" data-app aria-busy="true" />;
  if (session.status === "out") {
    return (
      <PageWidget title={appstore.title} lead={appstore.signIn}>
        <SignIn next={`/games/${id}/ios`} />
      </PageWidget>
    );
  }
  if (fatal && (!project || (open && project.buildId && !state))) {
    return (
      <PageWidget title={appstore.cantOpen} lead={fatal.message} leadRole="alert">
        <ButtonLink href="/games">{appstore.yourGames}</ButtonLink>
      </PageWidget>
    );
  }
  if (!project || !me || (open && project.buildId && !state)) {
    return (
      <main className="droid playwiz" data-app aria-busy="true">
        <p className="mine__lead">{appstore.opening}</p>
      </main>
    );
  }

  const back = `/games/${id}`;
  const head = (
    <header className="droid__head">
      <h1 className="title mine__title droid__title">{appstore.title}</h1>
      <p className="mine__lead">{appstore.lead}</p>
      <Link href={back} className="droid__back">
        <ArrowLeft size={16} weight="bold" aria-hidden="true" />
        {appstore.back}
      </Link>
    </header>
  );
  const title = <title>{appstore.documentTitle(project.name)}</title>;

  if (!on) {
    return (
      <main className="droid playwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{appstore.off}</p>
          <ButtonLink href={back} look="quiet">
            {appstore.noGame.action}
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
          <h2 className="title droid__h2">{appstore.plan.title}</h2>
          <p className="acct__note">{appstore.plan.text}</p>
          <ul className="playwiz__makes">
            {appstore.plan.makes.map((line) => (
              <li key={line}>
                <Check size={18} weight="bold" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
          <div className="acct__buttons">
            <ButtonLink href={appstore.plan.href}>{appstore.plan.action}</ButtonLink>
            <ButtonLink href={back} look="quiet">
              {appstore.noGame.action}
            </ButtonLink>
          </div>
        </Card>
      </main>
    );
  }
  if (!project.buildId || !state) {
    return (
      <main className="droid playwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{appstore.noGame.text}</p>
          <ButtonLink href={back}>{appstore.noGame.action}</ButtonLink>
        </Card>
      </main>
    );
  }

  const statusOf = (s: AppStoreStepId): PlayStepStatus => state.steps.find((x) => x.id === s)?.status ?? "todo";
  const index = STEP_ORDER.indexOf(step);
  const status = statusOf(step);
  const doneCount = STEP_ORDER.filter((s) => statusOf(s) === "done").length;
  const prev = index > 0 ? STEP_ORDER[index - 1] : null;
  const next = index < STEP_ORDER.length - 1 ? STEP_ORDER[index + 1] : null;
  // Next turns hot once the step is done, except while the build step shows its own hot action (Build again, Build this
  // version, Open the chat): one hot button at a time.
  const nextHot = status === "done" && !(step === "build" && buildActs(state));

  let body;
  if (step === "account") body = <AccountStep account={state.progress.account} onChange={(a) => saver.save({ account: a })} />;
  else if (step === "key") body = <KeyStep account={state.account} now={now} onAccount={onAccount} />;
  else if (step === "codemagic") body = <CodemagicStep account={state.account} now={now} onAccount={onAccount} />;
  else if (step === "app") body = <AppStep state={state} projectId={id} onIos={onIos} go={go} />;
  else if (step === "build") body = <BuildStep state={state} project={project} onBuild={(b) => setState((s) => (s ? withBuild(s, b) : s))} onIos={onIos} go={go} />;
  else if (step === "listing")
    body = (
      <>
        <ListingPictures state={state} projectId={id} save={saver.save} onState={setState} />
        <ListingTexts state={state} save={saver.save} />
      </>
    );
  else body = <ConsoleStep state={state} projectId={id} save={saver.save} go={go} />;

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
          <p className="figures playwiz__done">{appstore.count(doneCount)}</p>
          <StepList
            label={appstore.stepsLabel}
            current={step}
            words={{ ...appstore.status, step: appstore.stepWord }}
            onPick={go}
            steps={STEP_ORDER.map((s) => ({ id: s, title: appstore.steps[s].title, status: statusOf(s), href: `/games/${id}/ios?step=${s}` }))}
          />
        </Card>
        <Card className="playwiz__step" aria-labelledby="ios-step-title" data-step={step}>
          <h2 id="ios-step-title" ref={heading} tabIndex={-1} className="title playwiz__h2">
            {appstore.steps[step].title}
          </h2>
          <p className="figures playwiz__of">
            {appstore.stepOf(index + 1)}
            {status !== "todo" && ` · ${appstore.status[status]}`}
          </p>
          <p className="acct__note playwiz__lead">{appstore.steps[step].lead}</p>
          {"computer" in appstore.steps[step] && <p className="field-hint playwiz__oncomputer">{appstore.onComputer}</p>}
          {body}
          <p className="figures playwiz__saved" role="status">
            {saver.saving === "saving" ? appstore.saving : saver.saving === "saved" ? appstore.saved : ""}
          </p>
          {saver.saving === "failed" && saver.error && <p className="field-hint">{appstore.notSaved}</p>}
          <nav className="playwiz__pager" aria-label={appstore.nav.label}>
            {prev && (
              <Button look="quiet" onClick={() => go(prev)}>
                {appstore.nav.back}
              </Button>
            )}
            {next ? (
              <Button look={nextHot ? "hot" : "quiet"} onClick={() => go(next)}>
                {appstore.nav.nextTo(appstore.steps[next].title)}
              </Button>
            ) : (
              <ButtonLink href={back} look="quiet">
                {appstore.nav.last}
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
