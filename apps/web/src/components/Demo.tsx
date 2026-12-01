"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowCounterClockwise } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { demoClosing, demoGame, demoSteps, demoWork, type DemoStep } from "@/content/demo";
import { GameFrame } from "./GameFrame";

/**
 * The live simulation: the sentence is typed, the build runs, the real first version plays;
 * then the real edits from the same game's history, each swapping in that version's build.
 */
type Line = { id: number; who: "you" | "agent"; text: string; stat?: string; typing?: boolean };

export function Demo() {
  const reduce = useReducedMotion();
  const [lines, setLines] = useState<Line[]>([]);
  const [version, setVersion] = useState<DemoStep | null>(null);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [started, setStarted] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  // On a wide screen the chat is as tall as the game and scrolls inside (globals.css .demo__chat): it follows the newest
  // message, as a chat app does, unless the visitor has scrolled up to read; on a phone it grows and this does nothing.
  const chat = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const timers = useRef<number[]>([]);
  const idRef = useRef(0);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const run = useCallback(async () => {
    const wait = (ms: number) =>
      new Promise<void>((res) => {
        timers.current.push(window.setTimeout(res, reduce ? Math.min(ms, 150) : ms));
      });
    clear();
    following.current = true;
    setLines([]);
    setVersion(null);
    setDone(false);
    setRunning(true);
    const add = (line: Omit<Line, "id">) => {
      const id = ++idRef.current;
      setLines((l) => [...l, { ...line, id }]);
      return id;
    };
    const patch = (id: number, p: Partial<Line>) =>
      setLines((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

    for (const step of demoSteps) {
      // You type.
      const id = add({ who: "you", text: "", typing: true });
      if (reduce) {
        patch(id, { text: step.text, typing: false });
      } else {
        // 22 ms a letter, a long first message faster: typing never takes more than ~3.5 s.
        const perLetter = Math.min(22, 3500 / step.text.length);
        for (let i = 1; i <= step.text.length; i++) {
          patch(id, { text: step.text.slice(0, i) });
          await wait(perLetter);
        }
        patch(id, { typing: false });
      }
      await wait(500);
      // The agent works: real minutes, shown in seconds.
      const stages = demoWork[step.kind];
      const agentId = add({ who: "agent", text: stages[0] + "…", stat: step.tier });
      for (let s = 1; s < stages.length; s++) {
        await wait(900);
        patch(agentId, { text: stages[s] + "…" });
      }
      await wait(900);
      patch(agentId, { text: "Ready to play", stat: `took ${step.minutes.toFixed(1)} min on ${step.tier}` });
      setVersion(step);
      await wait(step.holdMs ?? (step.kind === "new" ? 6500 : 5000));
    }
    add({ who: "agent", text: demoClosing });
    setRunning(false);
    setDone(true);
  }, [reduce]);

  useLayoutEffect(() => {
    const el = chat.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [lines, done]);

  // Start when the section comes into view, once; stop the timers if the page leaves.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          setStarted(true);
          void run();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clear();
    };
  }, [run]);

  return (
    <div className="widget demo" ref={section}>
      <div
        className="demo__chat"
        ref={chat}
        role="log"
        aria-live="polite"
        aria-label="The demo's chat"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.map((l) => (
          <div key={l.id} className={`bubble${l.who === "agent" ? " bubble--agent" : ""}`}>
            {l.text}
            {l.typing && <i className="caret" aria-hidden="true" />}
            {l.stat && <small>{l.stat}</small>}
          </div>
        ))}
        {!started && <div className="bubble bubble--agent">Scroll here to watch a game get built.</div>}
        {done && (
          <Button look="quiet" className="demo__replay" onClick={() => void run()}>
            <ArrowCounterClockwise size={18} weight="bold" aria-hidden="true" />
            Play it again
          </Button>
        )}
      </div>
      <div className="demo__stage">
        {version ? (
          <GameFrame key={version.id} slug={version.id} poster={version.poster} name={demoGame.name} mode="auto" />
        ) : (
          <div className="demo__empty">
            <span>{running ? "Building…" : "Your game appears here."}</span>
          </div>
        )}
        <div className="demo__caption">
          <b>{version ? (version.kind === "new" ? "First build" : `After: ${version.text}`) : demoGame.name}</b>
          <span className="figures">{version ? `${version.tier}, ${version.minutes.toFixed(1)} min` : "live, playable"}</span>
        </div>
      </div>
    </div>
  );
}
