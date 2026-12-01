"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { ArrowSquareOut, ArrowsOut, Play, X } from "@phosphor-icons/react";
import { InkPill, InkPillLink } from "@/components/ui/InkPill";
import { Pressable } from "@/components/ui/Pressable";
import { TextButton } from "@/components/ui/TextButton";
import { site } from "@/content/site";
import type { Orientation } from "@/content/games";
import { RotateHint } from "./RotateHint";

/** `quiet`: a Free build's mark starts small, without its few seconds of "Made with" (play.html `mark=quiet`). `tune`:
 * numbers to try, as JSON (the Tune panel, 2026-11-22: play.html starts the game with them, only inside the site). */
export const playUrl = (slug: string, auto = false, quiet = false, tune?: string) =>
  `${site.gamesOrigin}/play.html?g=${encodeURIComponent(slug)}${auto ? "&auto=1" : ""}${quiet ? "&mark=quiet" : ""}${tune ? `&tune=${encodeURIComponent(tune)}` : ""}`;


const gamesOrigin = new URL(site.gamesOrigin).origin;

/**
 * What a game may do in its frame (security review 10-20): everything a game needs, but never navigate this page (no
 * `allow-top-navigation*`), so a published game's own code (Godot's JavaScriptBridge) can't send the share page to
 * another site. `allow-same-origin` keeps the frame its own origin, the games origin (typeplay.dev; :3001 here), which
 * Godot needs for its saves (IndexedDB) and play.html for its messages; it is safe because that origin is never the
 * site's: the frame stays cross-origin and can't reach typeplay.app's page, cookies or storage. A link out (the Free
 * mark's typeplay.app, a game's own link) opens a new tab, which leaves the sandbox. Full screen and autoplay come from
 * `allow` below; pointer lock, orientation lock, downloads, forms and dialogs from here. Every game on the site runs in
 * this one frame (the share page, /explore's top game, the app, the launcher, the demo), so none needs more.
 * `scripts/frame-sandbox-test.mjs` reads this line.
 */
export const GAME_SANDBOX =
  "allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-downloads allow-forms allow-modals allow-orientation-lock";

// Phones and tablets: no hover, a finger for a pointer. Play opens them full screen.
const TOUCH = "(hover: none) and (pointer: coarse)";
const PORTRAIT = "(orientation: portrait)";

const subscribePortrait = (onChange: () => void) => {
  const mq = window.matchMedia(PORTRAIT);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};
const isPortrait = () => window.matchMedia(PORTRAIT).matches;
const isPortraitOnServer = () => false;

// Fullscreen with the prefixed API that older iPad Safari still needs. iPhone Safari has neither
// for anything but video, so it gets the fixed layer instead.
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => void;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: Orientation) => Promise<void> };

const fsDoc = () => document as FsDocument;
const fullscreenElement = () => fsDoc().fullscreenElement ?? fsDoc().webkitFullscreenElement ?? null;

function requestFullscreen(el: FsElement): Promise<void> {
  const d = fsDoc();
  if (el.requestFullscreen && d.fullscreenEnabled) {
    return Promise.resolve(el.requestFullscreen({ navigationUI: "hide" }));
  }
  if (el.webkitRequestFullscreen && d.webkitFullscreenEnabled) {
    return new Promise((resolve, reject) => {
      const done = (ok: boolean) => {
        d.removeEventListener("webkitfullscreenchange", onChange);
        d.removeEventListener("webkitfullscreenerror", onError);
        window.clearTimeout(timer);
        if (ok) resolve();
        else reject(new Error("full screen refused"));
      };
      const onChange = () => done(fullscreenElement() === el);
      const onError = () => done(false);
      const timer = window.setTimeout(() => done(false), 1500);
      d.addEventListener("webkitfullscreenchange", onChange);
      d.addEventListener("webkitfullscreenerror", onError);
      el.webkitRequestFullscreen!();
    });
  }
  return Promise.reject(new Error("no full screen here"));
}

function exitFullscreen() {
  const d = fsDoc();
  if (d.exitFullscreen) d.exitFullscreen().catch(() => {});
  else d.webkitExitFullscreen?.();
}

// Android turns the screen for us; iOS and desktop refuse, which is fine: the hint covers it.
function lockOrientation(to: Orientation): Promise<void> {
  try {
    const o = screen.orientation as LockableOrientation | undefined;
    return o?.lock ? o.lock(to).catch(() => {}) : Promise.resolve();
  } catch {
    return Promise.resolve();
  }
}
function unlockOrientation() {
  try {
    screen.orientation?.unlock();
  } catch {
    // not locked, or no API
  }
}

/** What a parent can do with the frame: its own Full screen control calls `fullscreen`, in the click; `focus` gives the
 * game the keyboard again (after a control over it was used); `start` starts it where it is, never full screen (the Tune
 * panel's numbers tried before Play). */
export type GameFrameHandle = { fullscreen: () => void; focus: () => void; start: () => void };

type Immersive = "fullscreen" | "layer" | null;

const focusRef = (r?: RefObject<HTMLElement | null>) => r?.current?.focus({ preventScroll: true });
type Leave = "control" | "key" | "back" | "browser";

/**
 * A playable game on the games origin, inside the site. Shows the poster until the engine runs.
 * `mode="click"` waits for a Play press (the launcher); `mode="auto"` loads at once (the demo).
 *
 * Immersive: on a phone or tablet, Play opens the game full screen and locks it to the game's
 * orientation; where the browser has no full screen (iPhone), a fixed layer covers the page and
 * the back gesture closes it. A rotate hint shows while the phone is held the other way. Leaving
 * keeps the game running in the frame. The way back in (and desktop's way in) is the parent's
 * Full screen control, outside the game, so it never covers a game's own buttons.
 */
export function GameFrame({
  slug,
  poster,
  name,
  mode = "click",
  autoStart = false,
  orientation = "landscape",
  fits = false,
  fullscreen = mode === "click",
  onReady,
  onInput,
  onEscape,
  returnFocus,
  notice,
  bar,
  tune,
  loadingLabel,
  side,
  ref,
}: {
  slug: string;
  /** The game's screenshot until the engine runs. Users' games have none: the frame shows its backdrop. */
  poster?: string;
  name: string;
  mode?: "click" | "auto";
  /** Click mode, but already playing: a new version of a game the player has started (the app). */
  autoStart?: boolean;
  orientation?: Orientation;
  /** The game fills every screen (platform "fill"): played either way up, so no lock and no turn-your-phone hint. */
  fits?: boolean;
  /** Offer full screen. Off for the demo, whose frame is swapped every few seconds. */
  fullscreen?: boolean;
  onReady?: (slug: string) => void;
  /** The player's first tap, click, key or gamepad button in the game since it loaded (play.html's "input", once a load). */
  onInput?: (slug: string) => void;
  /** Escape pressed inside the game while it is not full screen (the launcher closes). */
  onEscape?: () => void;
  /** Focused after the close control is used: the parent's Full screen control. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** Shown over the game while it is full screen, where the page around it can't be seen (the app: "Your game is ready"). */
  notice?: ReactNode;
  /** Over the top of the game while it is full screen (the app's update bar). Not a live region: the page reads it out. */
  bar?: ReactNode;
  /** Numbers to play the game with, as JSON (the Tune panel): a new value restarts the game with them, in a new frame
   * (not a navigation of this one, which would add a step to the browser's Back). */
  tune?: string;
  /** The loading pill's words in place of "Loading the game…" (the Tune panel: "Restarting with your numbers…"). */
  loadingLabel?: string;
  /** A second control under Close while full screen (the game page's Tune, 2026-11-22): one tap leaves full screen and
   * then runs `onClick`. `marked`: the hot dot (numbers tried and not kept). */
  side?: { label: string; icon: ReactNode; marked?: boolean; onClick: () => void };
  ref?: Ref<GameFrameHandle>;
}) {
  // Parents pass key={slug}, so a new game mounts a fresh frame; the game page keeps one frame for its versions instead
  // (a new version loads in it, full screen stays full screen), so a new slug starts its load afresh here.
  const [playing, setPlaying] = useState(mode === "auto" || autoStart);
  const [ready, setReady] = useState(false);
  // The loader said the game couldn't load (play.html's "error"): Try again mounts a fresh frame.
  const [failed, setFailed] = useState(false);
  // A poster that doesn't load (gone from the games origin) shows the frame's backdrop, not a broken picture.
  const [posterGone, setPosterGone] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The Free mark starts small (mark=quiet) in a game the player is already playing. Fixed when a game's frame is made:
  // a quiet that changed under a running frame would load the game again (the app's `played` turns on at its first frame).
  const [quiet, setQuiet] = useState(autoStart);
  // The build and the numbers it plays with: either one new loads the game afresh.
  const load = `${slug}|${tune ?? ""}`;
  const [loading, setLoading] = useState(load);
  if (load !== loading) {
    setLoading(load);
    setReady(false);
    setFailed(false);
    setPosterGone(false);
    setQuiet(autoStart || playing);
  }
  const [immersive, setImmersive] = useState<Immersive>(null);
  const [byTouch, setByTouch] = useState(false);
  // The orientation lock has answered: no hint flashes in the moment before Android turns.
  const [settled, setSettled] = useState(false);
  const [stay, setStay] = useState(false); // the player chose to keep the phone as it is
  const portrait = useSyncExternalStore(subscribePortrait, isPortrait, isPortraitOnServer);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // What the event listeners need, without re-subscribing on every change.
  const live = useRef({ immersive: null as Immersive, pushed: false, leftAt: 0, refocus: false, after: null as (() => void) | null });

  const setMode = useCallback((m: Immersive) => {
    live.current.immersive = m;
    setImmersive(m);
  }, []);

  const focusGame = useCallback(() => {
    const f = frame.current;
    if (!f) return;
    f.focus({ preventScroll: true });
    f.contentWindow?.postMessage("typeplay:focus", gamesOrigin);
  }, []);

  const leave = useCallback(
    (how: Leave, after?: () => void) => {
      const s = live.current;
      const was = s.immersive;
      if (!was) return;
      setMode(null);
      s.leftAt = performance.now();
      // Focus goes back to the parent's Full screen control, or `after` runs (the side control's own step). Leaving the
      // browser's full screen drops focus on the way out, so that case waits for the exit to have happened.
      const refocus = how === "control" && !after;
      if (was === "fullscreen" && fullscreenElement()) {
        s.refocus = refocus;
        s.after = after ?? null;
        exitFullscreen();
        // A browser that never says it left: the step runs anyway.
        if (after) {
          window.setTimeout(() => {
            if (s.after !== after) return;
            s.after = null;
            after();
          }, 1000);
        }
      } else if (refocus) {
        requestAnimationFrame(() => focusRef(returnFocus));
      } else if (after) {
        requestAnimationFrame(after);
      }
      if (was === "layer" && s.pushed) {
        s.pushed = false;
        if (how !== "back") history.back(); // drop the entry the layer pushed
      }
      unlockOrientation();
    },
    [setMode, returnFocus],
  );

  // Must run inside the click: browsers only grant full screen to a user gesture.
  const enter = useCallback(
    (touch: boolean) => {
      const el = box.current;
      if (!el || live.current.immersive) return;
      setByTouch(touch);
      setSettled(!touch);
      requestFullscreen(el)
        .then(() => {
          setMode("fullscreen");
          if (touch && !fits) void lockOrientation(orientation).finally(() => setSettled(true));
          else if (touch) setSettled(true);
          else focusGame();
        })
        .catch(() => {
          // No full screen (iPhone) or refused: cover the page instead, and let Back close it.
          setMode("layer");
          setSettled(true);
          history.pushState({ typeplay: "playing" }, "");
          live.current.pushed = true;
          if (!touch) focusGame();
        });
    },
    [orientation, fits, setMode, focusGame],
  );

  const play = () => {
    setPlaying(true);
    if (fullscreen && window.matchMedia(TOUCH).matches) enter(true);
  };

  // Full screen from outside, before or after Play: starts the game if needed.
  useImperativeHandle(
    ref,
    () => ({
      fullscreen: () => {
        setPlaying(true);
        enter(window.matchMedia(TOUCH).matches);
      },
      focus: focusGame,
      start: () => setPlaying(true),
    }),
    [enter, focusGame],
  );

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      // Only this frame's loader, on the games origin.
      if (e.origin !== gamesOrigin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.game !== slug) return;
      if (e.data.typeplay === "input") onInput?.(slug);
      if (e.data.typeplay === "ready") {
        setReady(true);
        setFailed(false);
        onReady?.(slug);
        // Desktop: the keyboard works at once, without a click into the game first; but a game that loaded by itself (a
        // new version) never takes the keyboard from where the player is typing (the chat's box).
        const at = document.activeElement;
        if (mode === "click" && !window.matchMedia(TOUCH).matches && (!at || at === document.body || at === frame.current)) focusGame();
      }
      // The loader couldn't load the game (gone from the games origin, the engine download dropped).
      if (e.data.typeplay === "error") {
        setFailed(true);
        setReady(false);
        if (live.current.immersive) leave("control");
      }
      // play.html passes Escape up, since the game holds the keyboard focus. One press steps
      // back one level: out of full screen, else out of the launcher.
      if (e.data.typeplay === "escape") {
        const s = live.current;
        if (s.immersive) leave("key");
        else if (performance.now() - s.leftAt > 500) onEscape?.();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [slug, onReady, onInput, onEscape, mode, focusGame, leave]);

  useEffect(() => {
    if (!fullscreen) return;
    const s = live.current;
    // Escape leaves full screen only; it must not also close the launcher behind it. The browser
    // may exit its full screen before the key arrives, hence the short grace after leaving.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!s.immersive && performance.now() - s.leftAt > 500) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      leave("key");
    };
    // Esc, Android back, or the browser's own exit.
    const onFullscreen = () => {
      if (fullscreenElement() === box.current) {
        if (s.immersive !== "fullscreen") setMode("fullscreen");
      } else if (s.immersive === "fullscreen") {
        leave("browser");
      } else if (s.refocus) {
        s.refocus = false;
        focusRef(returnFocus);
      } else if (s.after) {
        const after = s.after;
        s.after = null;
        after();
      }
    };
    // The back gesture closes the layer instead of leaving the page.
    const onPop = () => {
      if (s.pushed && s.immersive === "layer") leave("back");
    };
    const el = box.current;
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("webkitfullscreenchange", onFullscreen);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("webkitfullscreenchange", onFullscreen);
      window.removeEventListener("popstate", onPop);
      if (el && fullscreenElement() === el) exitFullscreen();
    };
  }, [fullscreen, leave, setMode, returnFocus]);

  // The frame outlives a version (the game page), so full screen on a phone follows a new version's way up.
  useEffect(() => {
    if (!live.current.immersive || !byTouch) return;
    if (fits) unlockOrientation();
    else void lockOrientation(orientation);
  }, [orientation, fits, byTouch]);

  const hint = immersive !== null && byTouch && settled && !stay && !fits && (orientation === "portrait") !== portrait;

  return (
    <div
      ref={box}
      className="gameframe"
      data-ready={ready || undefined}
      data-immersive={immersive ?? undefined}
      // A game that fills every screen takes the whole screen either way up: no letterbox (globals.css).
      data-orientation={fits ? "any" : orientation}
    >
      <div className="gameframe__screen">
        {poster && !posterGone && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            // A picture that failed before the page woke up never fires onError for React: caught on mount too.
            ref={(img) => {
              if (img?.complete && img.naturalWidth === 0) setPosterGone(true);
            }}
            className="gameframe__poster"
            src={poster}
            alt={`${name} while playing`}
            onError={() => setPosterGone(true)}
          />
        )}
        {playing && (
          <iframe
            ref={frame}
            key={`${slug}-${attempt}-${tune ?? ""}`}
            className="gameframe__frame"
            // A new version of a game the player is already playing: the Free mark doesn't introduce itself again.
            src={playUrl(slug, mode === "auto", quiet, tune)}
            title={`${name}, playable`}
            allow="autoplay; fullscreen"
            sandbox={GAME_SANDBOX}
          />
        )}
      </div>
      {!playing && (
        <Pressable className="gameframe__play" onClick={play}>
          <Play size={22} weight="fill" aria-hidden="true" />
          {/* In a narrow frame (an upright game on a phone, or in the app's stage) only "Play"
              shows; the name stays for screen readers and sits in the bar above anyway. */}
          <span className="gameframe__label">
            Play<span className="gameframe__name"> {name}</span>
          </span>
        </Pressable>
      )}
      {hint && <RotateHint to={orientation} onStay={() => setStay(true)} />}
      {playing && !ready && !failed && <div className="gameframe__loading">{loadingLabel ?? "Loading the game…"}</div>}
      {failed && (
        <div className="gameframe__loading gameframe__failed" role="alert">
          This game couldn&apos;t load.
          <TextButton
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            Try again
          </TextButton>
        </div>
      )}
      {immersive && notice && (
        <div className="gameframe__notice" role="status">
          {notice}
        </div>
      )}
      {immersive && bar && <div className="gameframe__bar">{bar}</div>}
      {immersive && (
        <Pressable className="gameframe__exit" aria-label="Close full screen" onClick={() => leave("control")}>
          <X size={20} weight="bold" aria-hidden="true" />
        </Pressable>
      )}
      {immersive && side && (
        <Pressable className="gameframe__exit gameframe__side" aria-label={side.label} onClick={() => leave("control", side.onClick)}>
          {side.icon}
          {side.marked && <span className="gameframe__mark" aria-hidden="true" />}
        </Pressable>
      )}
    </div>
  );
}

/** Full screen, beside the frame and outside the game, so it never covers the game's own buttons (the launcher, the share
 * page, the gallery's first game, the game page). Its words drop where the bar has no room. */
export function FullScreenPill({ ref, onClick }: { ref?: Ref<HTMLButtonElement>; onClick: () => void }) {
  return <InkPill ref={ref} icon={<ArrowsOut size={18} weight="bold" aria-hidden="true" />} label="Full screen" onClick={onClick} />;
}

/** The game alone in a new tab, on the games origin (the launcher, the game page). */
export function NewTabPill({ slug, className }: { slug: string; className?: string }) {
  return <InkPillLink href={playUrl(slug)} newTab icon={<ArrowSquareOut size={18} weight="bold" aria-hidden="true" />} iconAfter label="New tab" className={className} />;
}
