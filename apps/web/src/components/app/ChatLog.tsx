"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowClockwise, Play, Plus } from "@phosphor-icons/react";
import type { Estimate, Message, ModelChoice, QueuePlace } from "@typeplay/shared";
import { Chip } from "@/components/ui/Chip";
import { cx } from "@/components/ui/cx";
import { Face } from "@/components/ui/Faces";
import { Pressable } from "@/components/ui/Pressable";
import { Pulse } from "@/components/ui/Pulse";
import { inLine, people as together } from "@/content/app";
import { MessagePictures } from "./MessagePictures";
import { QuestionsCard } from "./QuestionsCard";
import { clock, creditsWord, figuresLine, placeWords, ranWord } from "@/lib/format";

const modelName: Record<ModelChoice, string> = { fast: "Fast", smart: "Smart", best: "Best" };
/** Ideas shown at first; "More ideas" adds the rest of the 9 made under them (Luka, 10-25). */
const IDEAS_SHOWN = 3;

export type LiveLine = { messageId: string; text: string } | null;

/** The conversation: what the player asked, what came back, and what each answer cost. */
export function ChatLog({
  messages,
  live,
  queue,
  now,
  currentVersion,
  models,
  onPlay,
  onSuggest,
  onBigger,
  answering,
  me = null,
  shared = false,
}: {
  /** Who is reading (pair developing, 2026-11-04): their own messages say You; null: not known yet. */
  me?: string | null;
  /** More than one person has written in this game: each player message says who sent it. */
  shared?: boolean;
  messages: Message[];
  live: LiveLine;
  /** The game's build waiting for its turn: its place and rough wait (the queued answer shows them). */
  queue?: QueuePlace | null;
  now: number;
  /** The version playing now: only its message offers Play (older ones have Restore). */
  currentVersion: number | null;
  /** Phones: jump to the Play tab from the message that made the current version. */
  onPlay: () => void;
  /** A next-step idea was tapped: it goes into the box, to send or change first. */
  onSuggest: (text: string) => void;
  /** The AIs the player's plan has: a stop's one tap shows only when its bigger AI is one of them. */
  models: ModelChoice[];
  /** A stop's one tap (a change too big for its AI): the same message back in the box, the bigger AI picked; never sent. */
  onBigger: (text: string, model: ModelChoice) => void;
  /** Questions before a build (2026-11-04): the newest answer's are open while nothing else runs on the game (`busy`);
   * `cost` is the build's estimate on the AI they were asked on, `onAnswer` sends the answers, `onDraft` hears them as
   * they are picked. */
  answering?: { busy: boolean; cost: Estimate | null; onAnswer: (answers: (string | null)[]) => Promise<void>; onDraft?: (answers: (string | null)[]) => void; ownCredits?: boolean };
}) {
  // The newest answer's ideas for the next change, while its version is the one playing (a restore hides them): up to
  // 9, best first. Three show; "More ideas" adds the other six under them (the first three stay where they were, so
  // an earlier idea stays in sight) and goes until the next answer.
  const last = messages.at(-1);
  const all = last?.role === "agent" && last.status === "done" && last.versionN === currentVersion ? (last.suggestions ?? []).slice(0, 9) : [];
  const [opened, setOpened] = useState<string | null>(null); // the answer whose ideas are all shown
  const allShown = !!last && opened === last.id;
  const ideas = allShown ? all : all.slice(0, IDEAS_SHOWN);
  const more = !allShown && all.length > IDEAS_SHOWN;
  // The newest answer stopped a change too big for its AI (the size check, Message.biggerModel): one tap, on the player's
  // side like the ideas, puts the message they sent back in the box with the bigger AI picked.
  const asked = messages.at(-2);
  const bigger = last?.role === "agent" && last.status === "done" && last.biggerModel && models.includes(last.biggerModel) && asked?.role === "user" ? last.biggerModel : null;
  // Someone else's questions, open (pair developing): read only here, with who answers them.
  const othersQuestions = last?.role === "agent" && last.status === "done" && last.questions && last.by && me && last.by.id !== me ? last.by.name : null;
  // The newest answer's questions (asked before a build) take their answers while nothing else runs on the game: only
  // from the one who asked them.
  const openQuestions = last?.role === "agent" && last.status === "done" && last.questions && answering && !answering.busy && !othersQuestions ? last.id : null;
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true); // follow new messages while the reader is at the bottom

  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, live?.text]);

  // The list was hidden (the phone's Play tab) or the window changed size: stay at the bottom.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <ol
      ref={list}
      className="log"
      aria-label="Messages"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {messages.map((m) => {
        if (m.role === "agent") {
          return (
            <AgentMessage
              key={m.id}
              m={m}
              live={live?.messageId === m.id ? live.text : null}
              queue={queue ?? null}
              now={now}
              current={m.versionN != null && m.versionN === currentVersion}
              onPlay={onPlay}
              answering={m.id === openQuestions ? answering : undefined}
              forWhom={shared && m.by && m.by.id !== me ? m.by.name : null}
              answeredBy={m.id === last?.id ? othersQuestions : null}
            />
          );
        }
        // A shared game: who sent it, above it (You for yours); someone else's in ink.
        const mine = !shared || (!!m.by && m.by.id === me);
        return (
          <li key={m.id} className={cx("msg", "msg--you", !mine && "msg--other")}>
            {shared && (
              <span className="msg__by">
                {!mine && <Face person={m.by ?? { name: "?", avatarUrl: null }} size="small" />}
                <span>{mine ? together.you : (m.by?.name ?? together.formerMember)}</span>
              </span>
            )}
            {m.images?.length ? <MessagePictures images={m.images} /> : null}
            <p className="bubble">{m.text}</p>
          </li>
        );
      })}
      {bigger && (
        <li key={`bigger-${last!.id}`} className="ideas">
          <div className="ideas__list">
            <Chip icon={<ArrowClockwise size={15} weight="bold" aria-hidden="true" />} onClick={() => onBigger(asked!.text, bigger)}>
              Use {modelName[bigger]} for this
            </Chip>
          </div>
        </li>
      )}
      {ideas.length > 0 && (
        <li key={`ideas-${last!.id}`} className="ideas">
          <p className="ideas__label" id="ideas-label">
            Ideas for your next change
          </p>
          <div className="ideas__list" role="group" aria-labelledby="ideas-label">
            {ideas.map((idea) => (
              <Chip key={idea} onClick={() => onSuggest(idea)}>
                {idea}
              </Chip>
            ))}
            {more && (
              <Chip
                icon={<Plus size={15} weight="bold" aria-hidden="true" />}
                onClick={(e) => {
                  const group = e.currentTarget.parentElement;
                  setOpened(last!.id);
                  // The button goes with the tap: the keyboard moves on to the first new idea, and the chat (not the
                  // page: on a phone that hid the top bar) scrolls to the end so the six new ones are in view.
                  requestAnimationFrame(() => {
                    group?.querySelectorAll<HTMLElement>(".chip")[IDEAS_SHOWN]?.focus({ preventScroll: true });
                    const el = list.current;
                    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
                    el?.scrollTo({ top: el.scrollHeight, behavior: still ? "auto" : "smooth" });
                  });
                }}
              >
                More ideas
              </Chip>
            )}
          </div>
        </li>
      )}
    </ol>
  );
}

function AgentMessage({
  m,
  live,
  queue,
  now,
  current,
  onPlay,
  answering,
  forWhom = null,
  answeredBy = null,
}: {
  m: Message;
  live: string | null;
  queue: QueuePlace | null;
  now: number;
  current: boolean;
  onPlay: () => void;
  /** Its questions are open (the newest answer, nothing else running): how to send their answers, and who hears them as
   * they are picked (the composer's Send carries them). */
  answering?: { cost: Estimate | null; onAnswer: (answers: (string | null)[]) => Promise<void>; onDraft?: (answers: (string | null)[]) => void; ownCredits?: boolean };
  /** A shared game: the build answers someone else's message (its going and waiting lines say for whom). */
  forWhom?: string | null;
  /** A shared game: its questions are open and someone else answers them (said under them). */
  answeredBy?: string | null;
}) {
  // "Fast", or "Fast, high effort" when the effort wasn't the usual medium.
  const model = m.model ? `${modelName[m.model]}${m.effort && m.effort !== "medium" ? `, ${m.effort} effort` : ""}` : null;
  const whom = forWhom ? ` · ${together.forWhom(forWhom)}` : "";
  const playButton = (
    <Pressable className="msg__play" onClick={onPlay}>
      <Play size={14} weight="fill" aria-hidden="true" />
      Play
    </Pressable>
  );
  if (m.status === "queued") {
    // Nothing runs yet: the still dot, the state, and the place and rough wait under it. Not a live region: the game page
    // has one announcer for the place (GameClient), so a screen reader hears a change once, not from every panel.
    return (
      <li className="msg msg--agent">
        <p className="bubble bubble--agent bubble--live">
          <Pulse still />
          <span className="bubble__line">{inLine.state}</span>
        </p>
        <span className="msg__meta figures">
          {model ? `${model}\u00a0· ` : ""}
          {queue ? placeWords(queue) : "in the queue"}
          {whom}
        </span>
      </li>
    );
  }
  if (m.status === "running") {
    return (
      <li className="msg msg--agent">
        <p className="bubble bubble--agent bubble--live" role="status">
          <Pulse />
          <span key={live ?? ""} className="bubble__line">
            {live || "Getting started"}
          </span>
        </p>
        <span className="msg__meta figures">
          {model ? `${model} · ` : ""}building {clock(m.startedAt ?? m.createdAt, now)}
          {whom}
        </span>
        {/* A new game that can be played while the rest is built (2026-12-26): a phone's way to it, as on a finished answer. */}
        {current && playButton}
      </li>
    );
  }
  const failed = m.status === "failed" || m.status === "refused";
  // A build that left the line without starting (stopped, waited too long, not allowed at its turn) never ran.
  // Two failures are charged (runs.service.ts fail(): status failed, credits > 0), a build stopped on a paid plan and one
  // stopped at its credit limit: the line says what it cost, never "not charged".
  const cost = failed && (m.credits ?? 0) > 0
    ? [m.stopped ? "Stopped" : "Stopped at your limit", creditsWord(m.credits ?? 0)]
    : failed
    ? [m.status === "refused" ? "Not made, not charged" : !m.startedAt ? "Didn't start, not charged" : m.stopped ? "Stopped, not charged" : "Didn't work, not charged"]
    : [creditsWord(m.credits ?? 0), m.versionN ? `version ${m.versionN}` : null];
  // The build time (HQ 11-04, a trial; to take it out, drop `ran` here and from the line): from the run's start to its
  // end, not its time in line, on every answer that ran ("Best, high effort · 20 min · 61.4 credits · version 1").
  const ran = m.startedAt && m.finishedAt ? ranWord(Date.parse(m.finishedAt) - Date.parse(m.startedAt)) : null;
  // Questions asked before a build (2026-11-04): open, the AI's line, what it cost, then the answers to pick with Build it;
  // answered or passed by (any message after them), the line with the questions listed under it, read only. No build time
  // on it: nothing was built.
  if (m.questions && !failed) {
    const lineId = `asked-${m.id}`;
    const meta = <span className="msg__meta figures">{figuresLine([model, ...cost])}</span>;
    return (
      <li className="msg msg--agent">
        {answering ? (
          <>
            <p id={lineId} className="bubble bubble--agent" lang={m.questions.lang}>
              {m.text}
            </p>
            {meta}
            <QuestionsCard
              messageId={m.id}
              questions={m.questions}
              model={model ?? "Fast"}
              cost={answering.cost}
              labelledBy={lineId}
              onAnswer={answering.onAnswer}
              onDraft={answering.onDraft}
              ownCredits={answering.ownCredits}
            />
          </>
        ) : (
          <>
            <div className="bubble bubble--agent" lang={m.questions.lang}>
              <p className="asked__line">{m.text}</p>
              <ul className="asked">
                {m.questions.items.map((q, i) => (
                  <li key={i}>{q.text}</li>
                ))}
              </ul>
            </div>
            {meta}
            {answeredBy && <span className="msg__note">{together.answering(answeredBy)}</span>}
          </>
        )}
      </li>
    );
  }
  return (
    <li className="msg msg--agent" data-failed={failed || undefined}>
      <p className="bubble bubble--agent">{m.text || "Done."}</p>
      <span className="msg__meta figures">{figuresLine([model, ran, ...cost])}</span>
      {current && !failed && playButton}
    </li>
  );
}
