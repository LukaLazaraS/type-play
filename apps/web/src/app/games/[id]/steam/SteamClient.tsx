"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check } from "@phosphor-icons/react";
import type { Project, RunEvent, SteamState, SteamStepId, SteamStepStatus } from "@typeplay/shared";
import { LiveStatus } from "@/components/app/LiveStatus";
import { SignIn } from "@/components/app/SignIn";
import { useOpenStep } from "@/components/app/useOpenStep";
import { AccountStep, BuildStep, PicturesStep, ReleaseStep, TextsStep, UploadStep } from "@/components/app/steam/SteamSteps";
import { useSteamSave } from "@/components/app/steam/useSteamSave";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card } from "@/components/ui/Card";
import { PageWidget } from "@/components/ui/PageWidget";
import { StepList } from "@/components/ui/StepList";
import { steam, STEP_ORDER } from "@/content/steam";
import { api, ApiFailure, watchProject, type StreamState } from "@/lib/api";
import { signOut, useSession } from "@/lib/session";

type Fatal = { code: ApiFailure["code"] | "server_error"; status: number; message: string };
const fatalOf = (e: unknown): Fatal => ({
  code: e instanceof ApiFailure ? e.code : "server_error",
  status: e instanceof ApiFailure ? e.status : 0,
  message: e instanceof Error ? e.message : String(e),
});
const isStep = (s: string | null): s is SteamStepId => !!s && (STEP_ORDER as string[]).includes(s);
/** While a build or a picture set is being made, the state is read again every few seconds too (the stream's
 * { type: "steam" } brings the end at once; this covers a stream that dropped meanwhile). */
const POLL_MS = 5000;

/** /games/<id>/steam: the Windows build and the guide to a Steam page. Signed out: sign in; the server's flag off: the
 * off line; Free: the plan panel and what it makes; no game yet: back to it; then six steps, one open at a time
 * (?step=<id>), the progress saved on the server (it survives a reload and another browser). */
export function SteamClient() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const signedIn = session.status === "in";
  const me = signedIn ? session.me : null;
  const [project, setProject] = useState<Project | null>(null);
  const [state, setState] = useState<SteamState | null>(null);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [stream, setStream] = useState<StreamState>("connecting");
  const streamRef = useRef<StreamState>("connecting");
  const [watchKey, setWatchKey] = useState(0);
  const waitingRef = useRef<() => boolean>(() => false);

  const on = !!me?.features?.windows;
  const paid = !!me && me.plan !== "free";
  const reload = useCallback(async () => {
    try {
      const next = await api.steam.state(id);
      setState((s) => (s && waitingRef.current() ? { ...next, progress: s.progress } : next));
    } catch (e) {
      setFatal(fatalOf(e));
    }
  }, [id]);
  const saver = useSteamSave(id, paid && !!state, setState, reload);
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
        case "steam":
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
    if (!signedIn || !id || !on) return;
    let live = true;
    Promise.all([api.project(id), api.steam.state(id)])
      .then(([p, s]) => {
        if (!live) return;
        setProject((now) => now ?? p);
        setState(s);
      })
      .catch((e: unknown) => live && setFatal(fatalOf(e)));
    const stop = watchProject(id, onEvent, onStream, (e) => setFatal(fatalOf(e)));
    return () => {
      live = false;
      stop();
    };
  }, [signedIn, id, on, onEvent, onStream, watchKey]);
  useEffect(() => {
    if (fatal?.code === "unauthorized" && fatal.status === 401) void signOut();
  }, [fatal]);
  const busy = state?.build.status === "making" || state?.assets.status === "making";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(t);
  }, [busy, reload]);

  const firstOpen = state ? (state.steps.find((s) => s.status !== "done")?.id ?? "release") : null;
  const step: SteamStepId = useOpenStep(`/games/${id}/steam`, isStep, firstOpen, "build");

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
    (to: SteamStepId) => {
      void saver.flush();
      moved.current = true;
      router.push(`/games/${id}/steam?step=${to}`, { scroll: false });
    },
    [router, id, saver],
  );

  const [said, setSaid] = useState("");
  const before = useRef<Map<SteamStepId, SteamStepStatus> | null>(null);
  useEffect(() => {
    if (!state) return;
    const was = before.current;
    before.current = new Map(state.steps.map((s) => [s.id, s.status]));
    if (!was) return;
    const changed = state.steps.find((s) => s.status !== "todo" && was.get(s.id) !== s.status);
    if (changed) setSaid(changed.status === "done" ? steam.said.done(steam.steps[changed.id].title) : steam.said.attention(steam.steps[changed.id].title));
  }, [state]);

  if (session.status === "loading") return <main className="droid playwiz" data-app aria-busy="true" />;
  if (session.status === "out") {
    return (
      <PageWidget title={steam.title} lead={steam.signIn}>
        <SignIn next={`/games/${id}/steam`} />
      </PageWidget>
    );
  }
  const back = `/games/${id}`;
  const head = (
    <header className="droid__head">
      <h1 className="title mine__title droid__title">{steam.title}</h1>
      <p className="mine__lead">{steam.lead}</p>
      <Link href={back} className="droid__back">
        <ArrowLeft size={16} weight="bold" aria-hidden="true" />
        {steam.back}
      </Link>
    </header>
  );
  if (me && !on) {
    return (
      <main className="droid playwiz steamwiz" data-app>
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{steam.off}</p>
          <ButtonLink href={back} look="quiet">
            {steam.noGame.action}
          </ButtonLink>
        </Card>
      </main>
    );
  }
  if (fatal && (!project || !state)) {
    return (
      <PageWidget title={steam.cantOpen} lead={fatal.message} leadRole="alert">
        <ButtonLink href="/games">{steam.yourGames}</ButtonLink>
      </PageWidget>
    );
  }
  if (!project || !state || !me) {
    return (
      <main className="droid playwiz steamwiz" data-app aria-busy="true">
        <p className="mine__lead">{steam.opening}</p>
      </main>
    );
  }
  const title = <title>{steam.documentTitle(project.name)}</title>;

  if (!paid) {
    return (
      <main className="droid playwiz steamwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel" data-panel="plan">
          <h2 className="title droid__h2">{steam.plan.title}</h2>
          <p className="acct__note">{steam.plan.text}</p>
          <ul className="playwiz__makes">
            {steam.plan.makes.map((line) => (
              <li key={line}>
                <Check size={18} weight="bold" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
          <div className="acct__buttons">
            <ButtonLink href={steam.plan.href}>{steam.plan.action}</ButtonLink>
            <ButtonLink href={back} look="quiet">
              {steam.noGame.action}
            </ButtonLink>
          </div>
        </Card>
      </main>
    );
  }
  if (!project.buildId) {
    return (
      <main className="droid playwiz steamwiz" data-app>
        {title}
        {head}
        <Card className="droid__panel">
          <p className="acct__note">{steam.noGame.text}</p>
          <ButtonLink href={back}>{steam.noGame.action}</ButtonLink>
        </Card>
      </main>
    );
  }

  const statusOf = (s: SteamStepId): SteamStepStatus => state.steps.find((x) => x.id === s)?.status ?? "todo";
  const index = STEP_ORDER.indexOf(step);
  const status = statusOf(step);
  const doneCount = STEP_ORDER.filter((s) => statusOf(s) === "done").length;
  const prev = index > 0 ? STEP_ORDER[index - 1] : null;
  const next = index < STEP_ORDER.length - 1 ? STEP_ORDER[index + 1] : null;

  let body;
  if (step === "build") body = <BuildStep projectId={id} state={state} onState={setState} />;
  else if (step === "account") body = <AccountStep state={state} save={saver.save} />;
  else if (step === "upload") body = <UploadStep state={state} save={saver.save} />;
  else if (step === "pictures") body = <PicturesStep projectId={id} state={state} save={saver.save} onState={setState} />;
  else if (step === "texts") body = <TextsStep state={state} save={saver.save} />;
  else body = <ReleaseStep state={state} save={saver.save} />;

  return (
    <main className="droid playwiz steamwiz" data-app>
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
          <p className="figures playwiz__done">{steam.count(doneCount)}</p>
          <StepList
            label={steam.stepsLabel}
            current={step}
            words={{ ...steam.status, step: steam.stepWord }}
            onPick={go}
            steps={STEP_ORDER.map((s) => ({ id: s, title: steam.steps[s].title, status: statusOf(s), href: `/games/${id}/steam?step=${s}` }))}
          />
        </Card>
        <Card className="playwiz__step" aria-labelledby="steam-step-title" data-step={step}>
          <h2 id="steam-step-title" ref={heading} tabIndex={-1} className="title playwiz__h2">
            {steam.steps[step].title}
          </h2>
          <p className="figures playwiz__of">
            {steam.stepOf(index + 1)}
            {status !== "todo" && ` · ${steam.status[status]}`}
          </p>
          <p className="acct__note playwiz__lead">{steam.steps[step].lead}</p>
          {body}
          <p className="figures playwiz__saved" role="status">
            {saver.saving === "saving" ? steam.saving : saver.saving === "saved" ? steam.saved : ""}
          </p>
          {saver.saving === "failed" && saver.error && <p className="field-hint">{steam.notSaved}</p>}
          <nav className="playwiz__pager" aria-label={steam.stepsLabel}>
            {prev && (
              <Button look="quiet" onClick={() => go(prev)}>
                {steam.nav.back}
              </Button>
            )}
            {next ? (
              <Button look={status === "done" ? "hot" : "quiet"} onClick={() => go(next)}>
                {steam.nav.nextTo(steam.steps[next].next)}
              </Button>
            ) : (
              <ButtonLink href={back} look="quiet">
                {steam.nav.last}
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
