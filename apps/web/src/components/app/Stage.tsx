"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { AndroidLogo, AppleLogo, ArrowClockwise, ChatCircleText, DeviceRotate, SlidersHorizontal, WindowsLogo, X } from "@phosphor-icons/react";
import type { Project } from "@typeplay/shared";
import { BuildLayers } from "@/components/BuildingIcon";
import { FullScreenPill, GameFrame, NewTabPill, type GameFrameHandle } from "@/components/GameFrame";
import { AppTile } from "@/components/ui/AppIcon";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextField } from "@/components/ui/Field";
import { InkPill, InkPillLink } from "@/components/ui/InkPill";
import { Tabs } from "@/components/ui/PillBar";
import { Pulse } from "@/components/ui/Pulse";
import { android } from "@/content/android";
import { appstore } from "@/content/appstore";
import { assets as assetWords, early as earlyWords, firstBuildNote, firstPlayMinutes, fitHint, inLine, models, newGameMinutes, questions, tune as tuneWords, update } from "@/content/app";
import { posterUrl } from "@/lib/urls";
import { api } from "@/lib/api";
import { aheadWord, clock, placeWords, playsWord, tooLong, waitWord, whenParts } from "@/lib/format";
import { isEarly } from "@/lib/versions";
import type { LiveLine } from "./ChatLog";
import { DeviceMenu, deviceFor, FILL, type Device } from "./DeviceMenu";
import { GameMenu } from "./GameMenu";
import { NotifyAsk } from "./NotifyAsk";
import { TOUCH, useMedia } from "./PlatformSwitch";
import { ReadyLine } from "./ReadyLine";
import { ShareMenu } from "./ShareMenu";
import { TunePanel, useTune } from "./Tune";
import { UpdateBar } from "./UpdateBar";
import { Versions } from "./Versions";
import { useWaitGames, WhileYouWait, type WaitGame } from "./WhileYouWait";
import { steam } from "@/content/steam";

/** Where app.css hides the device menu: a phone or tablet is already the real thing, a narrow window has no room. */
const NO_MENU = `${TOUCH}, (max-width: 700px)`;
/** A phone (not a tablet): touch, and the screen's short side under 600px. */
const PHONE = `${TOUCH} and (max-width: 599px), ${TOUCH} and (max-height: 599px)`;

/** Room kept around a device's drawn bezel (the widest, a tablet's, is 16 px). */
const BEZEL = 16;

/** The bar's steps when it runs out of room (app.css `.stage__bar[data-fit]`): the pills' words go, then the version line,
 * then the pills get a row of their own. */
const FIT_STEPS = ["icons", "tight", "rows"] as const;

let measurer: CanvasRenderingContext2D | null = null;
/** The least of the name that must show: its first word and "…" (a one-word name whole), at most 12em (a 60-letter word
 * can't have that much). Measured in the name's own font, as the words would be drawn. */
function nameFloor(name: HTMLElement) {
  const text = (name.textContent ?? "").trim();
  const word = text.split(/\s+/)[0] ?? "";
  const style = getComputedStyle(name);
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return 0;
  measurer.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  if ("letterSpacing" in measurer) measurer.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  return Math.min(measurer.measureText(word === text ? word : `${word}…`).width, 12 * parseFloat(style.fontSize));
}

/** The name is left less than its floor, or the pills run past the bar's edge (More cut off). */
function cramped(bar: HTMLElement) {
  const name = bar.querySelector<HTMLElement>(".stage__name");
  const actions = bar.querySelector<HTMLElement>(".stage__actions");
  if (!name || !actions) return false; // renaming: the box has the whole bar
  const edge = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
  if (actions.getBoundingClientRect().right > edge + 0.5) return true;
  return name.scrollWidth > name.clientWidth && name.getBoundingClientRect().width + 0.5 < nameFloor(name);
}

/**
 * Keeps the game's name readable and More whole whatever is in the bar (10-27: at 1440 px the device pill, Turn, Shared,
 * Android, Full screen and New tab left the name 0 px and cut More off). Measured, not a breakpoint, so a pill added later
 * is counted too: the bar as the page's own rules have it first; while it is cramped, the next step. Again whenever the
 * bar's width, its contents (a pill, a word, the name) or the fonts change. Each pass sets the attribute and reads the
 * layout in one go, before the browser paints, so nothing flickers. Returns the ref for the bar.
 */
function useFit() {
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const fit = () => {
      delete el.dataset.fit;
      for (const step of FIT_STEPS) {
        if (!cramped(el)) return;
        el.dataset.fit = step;
      }
    };
    fit();
    const size = new ResizeObserver(fit);
    size.observe(el);
    // What changes inside an open menu (its panel sits in the bar: "Copied", a busy switch) changes nothing in the bar.
    const inMenu = (r: MutationRecord) => !!(r.target instanceof Element ? r.target : r.target.parentElement)?.closest(".pop");
    const contents = new MutationObserver((records) => {
      if (!records.every(inMenu)) fit();
    });
    contents.observe(el, { childList: true, subtree: true, characterData: true });
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      size.disconnect();
      contents.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, []);
  return bar;
}

/** The game side of the game page: the playable frame, or the build on its way, and the versions. */
export function Stage({
  project,
  live,
  now,
  played,
  onPlayed,
  onRestore,
  onRetry,
  onQuestions = null,
  questionCount = 0,
  onChange,
  onAsk,
  android: androidOn,
  ios: iosOn = false,
  windows: windowsOn = false,
  pane = "play",
  onPane,
  fresh = false,
  assets: assetsPanel,
  onLeft,
}: {
  /** A member left the game from its More menu (pair developing): the page goes. */
  onLeft?: () => void;
  project: Project;
  live: LiveLine;
  now: number;
  /** The player has started this game once: new versions start playing by themselves. */
  played: boolean;
  onPlayed: () => void;
  onRestore: (n: number) => Promise<void>;
  /** No version yet and nothing running: build the first sentence again. */
  onRetry: (() => Promise<void>) | null;
  /** The AI's questions are open (2026-11-04; a first build's or a change's): the way to them in the chat (a phone's
   * other tab), and how many there are. */
  onQuestions?: (() => void) | null;
  questionCount?: number;
  /** A rename or a share changed the project. */
  onChange: (p: Project) => void;
  /** Puts a request in the chat's box (the "Made for phones" hint's one tap); the player still sends it. */
  onAsk: (text: string) => void;
  /** This server builds Android apps (Me.features.android): the Android pill shows. */
  android: boolean;
  /** The App Store wizard is on for this account (Me.features.ios, 2026-12-14): the App Store pill shows (the More menu's
   * row on a phone, where the bar has no room for it). */
  ios?: boolean;
  /** The Windows build and Steam guide is on for this account (Me.features.windows, 2026-12-15): its pill shows (the More
   * menu's row on a phone). */
  windows?: boolean;
  /** What the stage shows (2026-11-04): the game, or its assets. The game's frame stays loaded under the assets. */
  pane?: "play" | "assets";
  /** The computer's switch in the bar (phones switch with the page's tabs). */
  onPane?: (pane: "play" | "assets") => void;
  /** A new version the player hasn't seen in the frame yet: the switch's Play wears the hot dot. */
  fresh?: boolean;
  /** The Assets tab's panel, shown in place of the game. */
  assets?: ReactNode;
}) {
  const frame = useRef<GameFrameHandle>(null);
  // Pair developing (2026-11-04): the owner's controls (Share, Android) show only for the owner; an older API: the owner.
  const owns = !project.access || project.access.role === "owner";
  // A new version doesn't restart a game in play (Luka, 11-04: a change he sent finished while he kept playing, and his
  // progress was gone). The frame runs `shown`; a version the AI just made takes its place by itself only while the
  // player hasn't touched the game since it loaded (play.html's "input"; a loader without it never says so, and every
  // version loads at once, as before). Otherwise it waits behind the update bar's Restart. A restore loads at once.
  const [shown, setShown] = useState(project.buildId);
  const [handled, setHandled] = useState(project.buildId);
  const [touched, setTouched] = useState(false);
  const [later, setLater] = useState<string | null>(null); // the waiting build the player said Later to
  if (project.buildId !== handled) {
    setHandled(project.buildId);
    const made = project.messages.some((m) => m.role === "agent" && m.versionN != null && m.versionN === project.currentVersion);
    // Loads now (`touched` starts again with the load; a restore of the build already running loads nothing).
    if (!(made && touched && shown) && project.buildId !== shown) {
      setShown(project.buildId);
      setTouched(false);
    }
  }
  const waitingVersion = project.buildId && shown && project.buildId !== shown ? project.currentVersion : null;
  // The version in the frame meanwhile (a restore shares its build with an older one: the newest of them).
  const playingVersion = waitingVersion != null ? project.versions.reduce((n, v) => (v.buildId === shown && v.n > n ? v.n : n), 0) || null : null;
  // A new game played before it was finished (2026-12-26): the finished one is the same version 1 with another build, so the
  // build in the frame is no version's any more. What waits is "the finished game", not a version.
  const earlyInFrame = waitingVersion != null && playingVersion == null;
  const finishedWaiting = earlyInFrame && waitingVersion === 1;
  // While a version waits, the frame keeps the shape of the build it runs (the new version may be made for another screen,
  // or the other way up): what the stage knows of it from when it last loaded.
  const [kept, setKept] = useState({ orientation: project.orientation, platform: project.platform });
  if (waitingVersion == null && (kept.orientation !== project.orientation || kept.platform !== project.platform)) {
    setKept({ orientation: project.orientation, platform: project.platform });
  }
  const shape = waitingVersion != null ? kept : project;
  // The error of the last Try again, shown only while nothing has happened since (no new message).
  const [retryError, setRetryError] = useState<{ text: string; after: number } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const full = useRef<HTMLButtonElement>(null);
  const running = project.status === "running";
  // It can be played already while the rest of it is built: a small line over the game says so, nothing counts versions yet.
  const early = isEarly(project);
  // Nothing counts versions until the finished game is in the frame: the strip coming in under a game in play would shrink it.
  const uncounted = early || earlyInFrame;
  // Its build waits for its turn (the build queue): where it is in line and the rough wait.
  const queued = project.status === "queued";
  const place = queued ? (project.queue ?? null) : null;
  const placeLine = place ? `${aheadWord(place.ahead)}, ${waitWord(place.waitMin)}` : null;
  // A first build that waited starts with its sky and ground in place (they were on the screen).
  const [waited, setWaited] = useState(false);
  if (queued && !waited) setWaited(true);
  // The last answer left the line without starting (no game yet): it didn't "not work", it never ran.
  const lastAnswer = project.messages.findLast((m) => m.role === "agent");
  const neverStarted = lastAnswer?.status === "failed" && !lastAnswer.startedAt;
  const runningMessage = running ? [...project.messages].reverse().find((m) => m.role === "agent" && m.status === "running") : undefined;
  const since = runningMessage ? (runningMessage.startedAt ?? runningMessage.createdAt) : null;
  const nextN = (project.versions.reduce((n, v) => Math.max(n, v.n), 0) || 0) + 1;

  // While the first build runs or waits for its turn: another game playing in the stage, picked from WhileYouWait.
  const firstBuild = (running || queued) && !project.buildId;
  const waitGames = useWaitGames(project.messages.find((m) => m.role === "user")?.text ?? "", firstBuild);
  const [waiting, setWaiting] = useState<WaitGame | null>(null);
  const ready = !!waiting && (!running || early) && !queued && !!project.buildId; // their game can be played (finished, or early)
  const [startOwn, setStartOwn] = useState(false); // "Play it": their game starts at once
  const [goFull, setGoFull] = useState(0);
  // A phone plays full screen (as GameFrame's own Play does): asked right after the tap that picked the game.
  useEffect(() => {
    if (goFull && window.matchMedia(TOUCH).matches) frame.current?.fullscreen();
  }, [goFull]);
  const playOwn = () => {
    setWaiting(null);
    setStartOwn(true);
  };
  // The preview's device (Luka, 10-24): the game at a phone's, a tablet's or a computer's own screen size, or filling
  // the stage (as before, the default). It is the same frame, resized: the game keeps running and fits itself to the
  // new size, as it would on that screen.
  const screen = useRef<HTMLDivElement>(null);
  // It opens on the device the game is made for (Luka, 10-25) until the player picks one; where the menu is hidden
  // (a phone, a tablet, a narrow window) the game fills the stage as before.
  const menu = useMedia(NO_MENU) === false;
  const [picked, setDevice] = useState<Device | null>(null);
  const device = !menu ? FILL : (picked ?? deviceFor(waiting ? null : shape.platform));
  const [turned, setTurned] = useState<boolean | null>(null); // null: the game's own way up
  const turns = device.kind !== "computer"; // phones and tablets
  const fits = waiting ? !!waiting.fits : shape.platform === "fill"; // either way up: a phone holds it upright
  const sideways = turns && (turned ?? (!fits && (waiting?.orientation ?? shape.orientation) === "landscape"));
  // "Made for phones" (Luka, 10-24): the game on a screen it isn't made for, with one tap to ask for it in the chat.
  // Where the menu shows, the previewed device: a phone game on a computer, a computer game on an upright phone (held
  // sideways it fits). Elsewhere the real screen: only an upright phone, for a computer game. Never a tablet (both
  // shapes fit) or a narrow computer window (the game fits it).
  const phone = useMedia(PHONE) === true;
  const upright = useMedia("(orientation: portrait)") === true;
  const madeFor = shape.platform === "phone" || shape.platform === "computer" ? shape.platform : null;
  const mismatch =
    !!madeFor && !!project.buildId && !waiting &&
    (menu
      ? (madeFor === "phone" && device.kind === "computer") || (madeFor === "computer" && device.kind === "phone" && !sideways)
      : madeFor === "computer" && phone && upright);
  // Hidden while a build or an export says what it's doing; its line keeps the room meanwhile (no jump in the frame).
  // Open questions (2026-11-04) take the line's place: the player's move comes first.
  const hint = mismatch && !running && !queued && project.status !== "exporting" && !onQuestions ? fitHint[madeFor!] : null;
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = screen.current;
    if (!el || !device.size) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [device]);
  const size = device.size && (sideways ? { w: device.size.h, h: device.size.w } : device.size);
  // Drawn smaller when the stage is smaller than the screen; the game still runs at the device's size.
  const scale = size && room ? Math.min(1, (room.w - 32 - 2 * BEZEL) / size.w, (room.h - 2 * BEZEL) / size.h) : 0;
  const screenAt = size && scale > 0 ? { ...size, scale } : null;
  const fitProps = {
    className: "stage__fit",
    "data-view": screenAt ? device.kind : undefined,
    style: screenAt ? { width: screenAt.w * screenAt.scale, height: screenAt.h * screenAt.scale } : undefined,
  };
  const frameProps = (orientation: Project["orientation"]) => ({
    className: "stage__frame",
    "data-orientation": orientation,
    "data-view": screenAt ? device.kind : undefined,
    style: screenAt ? ({ "--w": `${screenAt.w}px`, "--h": `${screenAt.h}px`, "--s": screenAt.scale } as CSSProperties) : undefined,
  });

  const restart = () => {
    setShown(project.buildId);
    setTouched(false);
    setLater(null);
    // The button goes with the bar: the keyboard stays in the game's frame, which then loads the new version.
    requestAnimationFrame(() => frame.current?.focus());
  };
  // The game keeps every key (Godot takes Tab too): Escape in the game is the keyboard's way to the bar (in full screen
  // the first Escape leaves it, as always).
  const updateBox = useRef<HTMLDivElement>(null);
  const toBar = () => updateBox.current?.querySelector("button")?.focus();
  const updateBar = waitingVersion != null && (
    <UpdateBar
      n={waitingVersion}
      finished={finishedWaiting}
      later={later === project.buildId}
      onRestart={restart}
      onLater={() => {
        setLater(project.buildId);
        frame.current?.focus(); // back to the game, where the player was
      }}
    />
  );

  // The Tune panel (2026-11-22): the game's numbers as sliders beside it (under it on an upright phone). Numbers being
  // tried restart the game in its frame (play.html `tune`), no AI and nothing kept; they keep playing when it closes.
  const [tuneOpen, setTuneOpen] = useState(false);
  const tune = useTune(project, tuneOpen, onChange);
  const tunePill = useRef<HTMLButtonElement>(null);
  const tuneHeading = useRef<HTMLHeadingElement>(null);
  const [tried, setTried] = useState(tune.param);
  // The frame restarts whenever the numbers tried change; it says "with your numbers" only while there are some (after
  // Keep or Undo it loads the game's own).
  const [restarting, setRestarting] = useState(false);
  if (tune.param !== tried) {
    setTried(tune.param);
    // Numbers brought back from the browser at load go into the frame as it is: played when the game starts.
    if (!tune.fromStore) {
      setRestarting(true);
      setTouched(false); // a restarted game hasn't been played yet: a new version may load in it by itself
      // A version waiting behind the update bar: the numbers are the current version's, so it plays that one now.
      if (waitingVersion != null) {
        setShown(project.buildId);
        setLater(null);
      }
    }
  }
  // Numbers tried before Play start the game where it is (never full screen: the panel stays in view).
  useEffect(() => {
    if (restarting) frame.current?.start();
  }, [restarting]);
  const openTune = () => {
    setTuneOpen(true);
    requestAnimationFrame(() => tuneHeading.current?.focus({ preventScroll: true }));
  };
  const closeTune = () => {
    tune.flush();
    setTuneOpen(false);
    requestAnimationFrame(() => tunePill.current?.focus({ preventScroll: true }));
  };
  const readyLine = <ReadyLine name={project.name} early={early} onPlay={playOwn} />;
  const bar = useFit();
  // The assets show in place of the game (2026-11-04): the pills that act on the game's frame go meanwhile.
  const listing = pane === "assets" && !!assetsPanel;
  const framed = (project.buildId || waiting) && !listing;
  const tunable = !!project.buildId && !waiting && !listing;

  return (
    <section className="stage" aria-label="Your game">
      <header ref={bar} className="stage__bar">
        {onPane && assetsPanel && (
          <Tabs
            label={assetWords.stage}
            tone="recess"
            className="stage__switch"
            value={pane}
            onChange={onPane}
            tabs={[
              {
                id: "play",
                label: (
                  <>
                    {assetWords.play}
                    {fresh && listing && (
                      <>
                        <span className="stage__dot" aria-hidden="true" />
                        <span className="sr-only">{assetWords.fresh}</span>
                      </>
                    )}
                  </>
                ),
                tabId: "ws-switch-play",
                panelId: "ws-screen",
              },
              { id: "assets", label: assetWords.tab, tabId: "ws-switch-assets", panelId: "ws-assets" },
            ]}
          />
        )}
        {renaming ? (
          <RenameForm project={project} onDone={() => setRenaming(false)} onChange={onChange} />
        ) : (
          <>
            <h1 className="title stage__name" title={project.name}>
              {project.name}
            </h1>
            {project.currentVersion !== null && !uncounted && (
              <span className="figures stage__version">
                version {project.currentVersion}
                {project.plays > 0 && <> · {playsWord(project.plays)}</>}
              </span>
            )}
          </>
        )}
        <div className="stage__actions">
          {tunable && (
            <InkPill
              ref={tunePill}
              className="stage__tune"
              expanded={tuneOpen}
              aria-controls={tuneOpen ? "ws-tune" : undefined}
              title={tuneWords.pillLabel(tuneOpen)}
              onClick={tuneOpen ? closeTune : openTune}
              icon={<SlidersHorizontal size={18} weight="bold" aria-hidden="true" />}
              label={tuneWords.pill}
            >
              {tune.unkept && (
                <>
                  <span className="stage__tunedot" aria-hidden="true" />
                  <span className="sr-only">{tuneWords.unkept}</span>
                </>
              )}
            </InkPill>
          )}
          {framed && <DeviceMenu id={project.id} value={device} onChange={setDevice} />}
          {framed && turns && (
            <InkPill
              className="devicepick__turn"
              aria-label={sideways ? `Turn the ${device.kind} upright` : `Turn the ${device.kind} sideways`}
              title={sideways ? "Turn upright" : "Turn sideways"}
              onClick={() => setTurned(!sideways)}
              icon={<DeviceRotate size={18} weight="bold" aria-hidden="true" />}
            />
          )}
          {/* Sharing and Android are the owner's (pair developing: a member builds, the owner publishes). */}
          {project.buildId && owns && <ShareMenu project={project} onChange={onChange} />}
          {project.buildId && androidOn && owns && (
            <InkPillLink
              href={`/games/${project.id}/android`}
              on={project.status === "exporting"}
              aria-label={project.status === "exporting" ? "Android: a build is running" : "Android: put it on a phone"}
              icon={<AndroidLogo size={18} weight="bold" aria-hidden="true" />}
              label={android.pill}
            />
          )}
          {project.buildId && iosOn && owns && (
            <InkPillLink
              href={`/games/${project.id}/ios`}
              className="stage__ios"
              aria-label={appstore.pillLabel}
              icon={<AppleLogo size={18} weight="bold" aria-hidden="true" />}
              label={appstore.pill}
            />
          )}
          {project.buildId && windowsOn && owns && (
            <InkPillLink
              href={`/games/${project.id}/steam`}
              className="stage__ios"
              aria-label={steam.entry}
              icon={<WindowsLogo size={18} weight="bold" aria-hidden="true" />}
              label={steam.pill}
            />
          )}
          {framed && <FullScreenPill ref={full} onClick={() => frame.current?.fullscreen()} />}
          {project.buildId && !listing && <NewTabPill slug={project.buildId} className="stage__newtab" />}
          <GameMenu project={project} onRename={() => setRenaming(true)} onLeft={onLeft} appStore={!!project.buildId && iosOn && owns} windows={!!project.buildId && windowsOn && owns} />
        </div>
      </header>

      {/* Always there (hidden while the game shows), so it keeps its place, filter and search across switches. */}
      {assetsPanel}
      {/* Another game while the first build runs: the build's line, then "ready" with the way to their game. */}
      {waiting && !listing && (
        <div className="stage__busy stage__wait" role="status" data-ready={ready || undefined}>
          {ready ? (
            readyLine
          ) : running ? (
            <>
              <Pulse />
              <span className="stage__busy-text">
                Building your game: {live?.text || "getting started"}
                {since && (
                  <span className="figures" aria-hidden="true">
                    {" "}
                    {clock(since, now)}
                  </span>
                )}
              </span>
              <InkPill size="small" icon={<X size={16} weight="bold" aria-hidden="true" />} onClick={() => setWaiting(null)}>
                Close
              </InkPill>
            </>
          ) : queued ? (
            <>
              <Pulse still />
              {/* The page's announcer reads the place out; this line would say it again every minute. */}
              <span className="stage__busy-text" aria-hidden="true">
                {inLine.pill}
                {placeLine && `: ${placeLine}`}
              </span>
              <InkPill size="small" icon={<X size={16} weight="bold" aria-hidden="true" />} onClick={() => setWaiting(null)}>
                Close
              </InkPill>
            </>
          ) : onQuestions ? (
            // The AI asked before building (2026-11-04): nothing failed, the questions wait in the chat.
            <>
              <span className="stage__busy-text">{questions.pill}</span>
              <InkPill
                size="small"
                onClick={() => {
                  setWaiting(null);
                  onQuestions();
                }}
              >
                {questions.go}
              </InkPill>
            </>
          ) : (
            <>
              <span className="stage__busy-text">Your game didn&apos;t build.{(lastAnswer?.credits ?? 0) > 0 ? "" : " Nothing was charged."}</span>
              <InkPill size="small" onClick={() => setWaiting(null)}>
                See what to do
              </InkPill>
            </>
          )}
        </div>
      )}
      {/* Always there when a game is, so the frame keeps its size when a build starts or ends. */}
      {project.buildId && !waiting && !listing && (
        <div className="stage__busy" data-hint={mismatch || undefined}>
          {/* What it's doing (or what it's made for) is read out; the hint's button is outside the live line. */}
          <p className="stage__live" role="status">
            {running && (
              <>
                <Pulse />
                <span className="stage__busy-text">{early ? earlyWords.line : `Making version ${nextN}: ${live?.text || "getting started"}`}</span>
              </>
            )}
            {queued && (
              <>
                <Pulse still />
                {/* The page's announcer reads the place out; this live line would say it again every minute. */}
                <span className="stage__busy-text" aria-hidden="true">
                  {inLine.version(nextN)}
                  {placeLine && `: ${placeLine}`}
                </span>
              </>
            )}
            {project.status === "exporting" && (
              <>
                <Pulse />
                <span className="stage__busy-text">{android.exporting.stage}</span>
              </>
            )}
            {/* A change the AI asks about first (2026-11-04): said here too, where a phone's Play tab shows it. */}
            {onQuestions && !running && !queued && <span className="stage__busy-text">{questions.live(questionCount, nextN)}</span>}
            {hint && <span className="fithint">{hint.made}</span>}
            {/* The update bar's one announcer (the bar itself, here and in full screen, is not a live region). */}
            {waitingVersion != null && later !== project.buildId && <span className="sr-only">{finishedWaiting ? earlyWords.said : update.said(waitingVersion)}</span>}
          </p>
          {hint && (
            <InkPill size="small" className="fithint__ask" icon={<ChatCircleText size={16} weight="bold" aria-hidden="true" />} onClick={() => onAsk(hint.ask)}>
              {hint.button}
            </InkPill>
          )}
          {onQuestions && !running && !queued && (
            <InkPill size="small" className="stage__toquestions" icon={<ChatCircleText size={16} weight="bold" aria-hidden="true" />} onClick={onQuestions}>
              {questionCount === 1 ? questions.goOne : questions.go}
            </InkPill>
          )}
        </div>
      )}

      {/* Under the assets the game keeps running in its frame, hidden (a game in play loses nothing). The split around it is
          always there, so the Tune panel opening beside it never moves the frame in the page (that would reload it). */}
      <div className="stage__split" data-tune={(tuneOpen && tunable) || undefined} hidden={listing}>
        <div ref={screen} id="ws-screen" className="stage__screen" hidden={listing}>
          {waiting ? (
            <div {...fitProps}>
              <div {...frameProps(waiting.orientation)}>
                <GameFrame
                  ref={frame}
                  key={`wait-${waiting.slug}`}
                  slug={waiting.slug}
                  poster={waiting.poster}
                  name={waiting.name}
                  orientation={waiting.orientation}
                  fits={!!waiting.fits}
                  mode="click"
                  autoStart
                  returnFocus={full}
                  notice={ready ? readyLine : undefined}
                />
              </div>
            </div>
          ) : project.buildId ? (
            <>
              <div {...fitProps}>
                <div {...frameProps(shape.orientation)}>
                  {/* One frame for every version: a new one loads in it, so full screen stays full screen. */}
                  <GameFrame
                    ref={frame}
                    key="game"
                    slug={shown ?? project.buildId}
                    poster={project.poster && waitingVersion == null ? posterUrl(project.buildId) : undefined}
                    name={project.name}
                    orientation={shape.orientation}
                    fits={shape.platform === "fill"}
                    mode="click"
                    autoStart={played || startOwn}
                    onReady={() => {
                      onPlayed();
                      setRestarting(false);
                    }}
                    tune={tune.param}
                    loadingLabel={restarting && tune.param ? tuneWords.restarting : undefined}
                    onInput={(slug) => slug === shown && setTouched(true)}
                    onEscape={updateBar ? toBar : undefined}
                    returnFocus={full}
                    bar={updateBar}
                    // Full screen (a phone's Play): Tune beside Close, one tap out to the panel.
                    side={
                      tunable
                        ? {
                            label: `${tuneWords.pillLabel(false)}${tune.unkept ? tuneWords.unkept : ""}`,
                            icon: <SlidersHorizontal size={20} weight="bold" aria-hidden="true" />,
                            marked: tune.unkept,
                            onClick: openTune,
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
              {/* Over the top of the game on the page, at its own size and as wide as the stage allows: a device preview may
                  draw the game small (scaled, or an upright phone a few hundred pixels wide). */}
              {updateBar && (
                <div ref={updateBox} className="stage__update">
                  {updateBar}
                </div>
              )}
            </>
          ) : running ? (
            <div className="stage__empty stage__empty--wait">
              <AppTile building landed={waited} className="stage__build">
                <BuildLayers />
              </AppTile>
              {/* Only the step is announced: the clock ticking inside the live region was read out every second. */}
              <p className="stage__line">
                <span role="status">{live?.text || "Getting started"}</span>
                {since && <span className="figures"> {clock(since, now)}</span>}
              </p>
              {/* Said once the build is under way: while the idea is read the AI may still ask first (2026-11-04), and then
                  it waits for the player instead of building. */}
              {live?.text && live.text !== "Reading your idea" && (
                <p className="stage__note">
                  {runningMessage?.model
                    ? firstBuildNote(models.find((m) => m.id === runningMessage.model)?.name ?? "", newGameMinutes[runningMessage.model], firstPlayMinutes[runningMessage.model])
                    : "This takes a few minutes. You can leave this page: it keeps building."}
                </p>
              )}
              <NotifyAsk tone="ink" />
              <WhileYouWait
                projectId={project.id}
                games={waitGames}
                onPlay={(g) => {
                  setWaiting(g);
                  setGoFull((n) => n + 1);
                }}
              />
            </div>
          ) : queued ? (
            <div className="stage__empty stage__empty--wait">
              {/* The sky and the ground, standing still: nothing more is built until its turn; then the sun and the robot paste in. */}
              <AppTile waiting className="stage__build">
                <BuildLayers />
              </AppTile>
              {/* The state, and its place on a line of its own (the page's announcer reads the place out when it changes). */}
              <p className="stage__line">
                {inLine.state}
                {place && <span className="figures stage__place">{placeWords(place)}</span>}
              </p>
              <p className="stage__note">
                {place && tooLong(place) ? inLine.long(whenParts(place.leavesAt).time) : inLine.note}
                {place?.lane === "free" && ` ${inLine.paidFirst}`}
              </p>
              <NotifyAsk tone="ink" />
              <WhileYouWait
                projectId={project.id}
                games={waitGames}
                onPlay={(g) => {
                  setWaiting(g);
                  setGoFull((n) => n + 1);
                }}
              />
            </div>
          ) : onQuestions ? (
            <div className="stage__empty stage__empty--wait">
              {/* The AI asks before it builds (2026-11-04): the questions are in the chat; nothing is built until Build it. The
                  sky and the ground stand still, as for a build waiting its turn: paused, the player's move. The way to the
                  chat only where it is another tab (phones); beside the chat its line says where they are. */}
              <AppTile waiting className="stage__build">
                <BuildLayers />
              </AppTile>
              <p className="stage__line">{questions.stageLine}</p>
              <p className="stage__note">{questions.stageNote}</p>
              <Button className="stage__toquestions" onClick={onQuestions}>
                <ChatCircleText size={18} weight="bold" aria-hidden="true" />
                {questionCount === 1 ? questions.goOne : questions.go}
              </Button>
            </div>
          ) : (
            <div className="stage__empty">
              <p className="stage__line">No game yet.</p>
              <p className="stage__note">
                {neverStarted
                  ? inLine.firstNotStarted
                  : `${lastAnswer?.stopped ? "You stopped the first build." : "The first build didn't work."}${(lastAnswer?.credits ?? 0) > 0 ? "" : " Nothing was charged."} Try again, or say it in other words in the chat.`}
              </p>
              {retryError && retryError.after === project.messages.length && <ErrorLine tone="sky">{retryError.text}</ErrorLine>}
              {onRetry && (
                <Button
                  busy={retrying}
                  onClick={() => {
                    setRetryError(null);
                    setRetrying(true);
                    const after = project.messages.length;
                    onRetry()
                      .catch((e: Error) => setRetryError({ text: e.message, after }))
                      .finally(() => setRetrying(false));
                  }}
                >
                  <ArrowClockwise size={18} weight="bold" aria-hidden="true" />
                  {retrying ? "Starting…" : "Try again"}
                </Button>
              )}
            </div>
          )}
        </div>
        {tuneOpen && tunable && (
          <TunePanel
            tune={tune}
            project={project}
            restarting={restarting && !!tune.param}
            headingRef={tuneHeading}
            onClose={closeTune}
            onAsk={(text) => {
              onAsk(text);
              if (window.matchMedia("(pointer: fine)").matches) requestAnimationFrame(() => document.getElementById("say")?.focus());
            }}
          />
        )}
        {/* In the split too: on a computer the panel runs down beside the versions, which stay under the game. */}
        {!listing && !uncounted && <Versions versions={project.versions} current={project.currentVersion} playing={playingVersion} running={running || queued} onRestore={onRestore} />}
      </div>
    </section>
  );
}

/** The name, editable in place: Enter or Save keeps it, Escape or Cancel puts it back. */
function RenameForm({ project, onDone, onChange }: { project: Project; onDone: () => void; onChange: (p: Project) => void }) {
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const next = name.replace(/\s+/g, " ").trim();
    if (!next || next === project.name) return onDone();
    setBusy(true);
    setError(null);
    try {
      onChange(await api.update(project.id, { name: next }));
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form className="rename" onSubmit={(e) => void save(e)} noValidate>
      <TextField
        id="rename"
        label="Name of the game"
        labelHidden
        tone="ink"
        boxClassName="rename__box"
        value={name}
        maxLength={60}
        autoFocus
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          }
        }}
        describedBy={error ? "rename-error" : undefined}
      />
      <Button type="submit" size="small" busy={busy} busyLabel="Saving…">
        Save
      </Button>
      <InkPill size="small" disabled={busy} onClick={onDone}>
        Cancel
      </InkPill>
      {error && (
        <ErrorLine id="rename-error" tone="sky" className="rename__error">
          {error}
        </ErrorLine>
      )}
    </form>
  );
}
