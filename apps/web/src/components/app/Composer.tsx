"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Stop } from "@phosphor-icons/react";
import type { CreditBalance, Effort, Estimate, Me, MessageImage, ModelChoice, QueuePlace } from "@typeplay/shared";
import { Ask } from "@/components/ui/Ask";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { CapNote } from "@/components/ui/CapNote";
import { Checkbox } from "@/components/ui/Checkbox";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { TextArea } from "@/components/ui/Field";
import { Strip } from "@/components/ui/Strip";
import { TextLink } from "@/components/ui/TextLink";
import { android } from "@/content/android";
import { early, gameIcon, inLine, MAX_TEXT, PASTE_CUT, people as together, pictures, questions } from "@/content/app";
import { picturesAsIcon } from "@/lib/icon";
import { checkoutHref, HOLD_LINE, pack, paddleOn, planAbove, planFacts } from "@/content/billing";
import { credits as siteCredits } from "@/content/site";
import { ApiFailure } from "@/lib/api";
import { capWarning } from "@/lib/capWarning";
import { dayOf, estimateCredits, estimateText, estimateWord, tooLong, untilUtcMidnight, usd, whenParts } from "@/lib/format";
import { saveAskFirst } from "@/lib/session";
import { planName } from "./AccountSlot";
import { EffortSwitch, effortLine, ModelSwitch, modelLine } from "./ModelPicker";
import { NotifyAsk } from "./NotifyAsk";
import { NotOnSale } from "./NotOnSale";
import { AddPictures, PictureTray, usePictureDrop, usePictureTray } from "./Pictures";
import { withAddresses } from "@/components/ui/Address";

type Props = {
  /** "new" until the first build has worked: then a message builds the game again. */
  kind: "new" | "edit";
  allowed: ModelChoice[];
  estimates: Partial<Record<ModelChoice, Estimate>>;
  effort: Effort;
  onEffort: (e: Effort) => void;
  running: boolean;
  /** Its build waits for its turn: nothing can be sent until it is done, and Stop takes it out of the line. */
  queued?: boolean;
  /** Where it waits (the tip says why a free build's place can move back, and when a long line would drop it). */
  queue?: QueuePlace | null;
  /** An Android build of this game is running: nothing can be sent until it is done (the API answers 409). */
  exporting?: boolean;
  /** What the player can spend: a note when it isn't enough for the picked model. */
  balance: CreditBalance | null;
  /** The plan and the subscription, for the credit panels and the past-due strip (null until GET /me answers). */
  me: Me | null;
  /** Where a purchase comes back to: this game's page. */
  backTo: string;
  /** `images`: the ids of the pictures in the box (2026-11-04), uploaded already; none: []. `ask`: "Ask me first" is ticked
   * (the AI may ask before it builds; 2026-11-04). */
  onSend: (text: string, model: ModelChoice, effort: Effort, confirm: boolean, images: string[], ask: boolean) => Promise<void>;
  /** The AI's questions are open (2026-11-04): what is sent now is their answer (never asks again: no tick), and on the AI
   * and effort they were asked on its price was agreed already (no price question). */
  answering?: { model: ModelChoice; effort: Effort } | null;
  onStop: () => Promise<void>;
  /** A tapped next-step idea (`n` counts the taps, so each tap lands once): added to the box (withIdea), focused. With
   * `model` (a stop's one tap: a change too big for its AI) the box holds just that text again, on that AI, with the
   * pictures that message carried (`images`) in place of the box's own. `files`: pictures added to the box's own as if
   * dropped on it (an asset's Change it, 2026-11-04: its picture, uploaded and checked like any other). */
  prefill?: { text: string; n: number; model?: ModelChoice; images?: MessageImage[]; files?: File[] } | null;
  /** Pair developing (2026-11-04): someone else owns this game and pays for what is sent here: their name. The cost says
   * whose credits, the out-of-credits answers are theirs to solve (no checkout here), and no strip about your own plan. */
  paidBy?: string | null;
  /** "Use this picture as the icon" with one picture in the box (lib/icon.ts picturesAsIcon, 2026-12-05): the picture
   * becomes the game's icon (its uploaded id), with no message and no credits. null: not the owner (pair developing),
   * who is told only the owner can; left out, such a message goes to the AI like any other. */
  onIcon?: ((imageId: string) => Promise<void>) | null;
  /** The build going or waiting is someone else's (their name): only they or the owner stop it, so no Stop here. */
  othersBuild?: string | null;
  /** The owner, and the build going or waiting is a member's (their name): Stop asks first, as it ends their work. */
  stopsOthers?: string | null;
  /** The build going is on a paid plan: a Stop charges the credits it used so far, so it asks first (2026-12-26). */
  stopPays?: boolean;
  /** The build running is a new game that can be played already (2026-12-26): Stop keeps it, and says so. */
  playable?: boolean;
};

/**
 * A tapped next-step idea added to what the box holds (Luka, 10-24): alone in an empty box, else joined on the way
 * one would type it ("Add coins to collect, add a double jump"), and never twice.
 */
export function withIdea(current: string, idea: string): string {
  const now = current.trimEnd();
  if (!now) return idea;
  if (now.toLocaleLowerCase().includes(idea.toLocaleLowerCase())) return current;
  if (/[.!?。！？]$/.test(now)) return `${now} ${idea}`;
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(idea)) return `${now}、${idea}`; // Japanese and Chinese join with their own comma
  // "Add" becomes "add" after a comma; "UFO enemies" stays as it is.
  const joined = /^\p{Lu}\p{Ll}/u.test(idea) ? idea.charAt(0).toLocaleLowerCase() + idea.slice(1) : idea;
  return `${now}, ${joined}`;
}

const modelNames: Record<ModelChoice, string> = { fast: "Fast", smart: "Smart", best: "Best" };

/** The API's answers that mean "no credits for this": each gets its own panel with the way out. */
type PanelKind = "no_credits" | "daily_limit" | "free_paused" | "billing_hold";
const PANELS: PanelKind[] = ["no_credits", "daily_limit", "free_paused", "billing_hold"];

/** Say what to change: the box, Fast / Smart / Best and the effort with their cost, Send, or Stop while building. */
export function Composer({
  kind,
  allowed,
  estimates,
  effort,
  onEffort,
  running,
  queued = false,
  queue = null,
  exporting = false,
  balance,
  me,
  backTo,
  onSend,
  onStop,
  prefill,
  answering = null,
  paidBy = null,
  othersBuild = null,
  stopsOthers = null,
  stopPays = false,
  playable = false,
  onIcon,
}: Props) {
  const going = running || queued; // a build of this game going or waiting: Stop instead of Send (yours, or as the owner)
  const stoppable = going && !othersBuild;
  // The owner's Stop on a member's build asks first (pair developing): it ends someone else's change. So does any Stop
  // that is charged: a paid plan's build that runs (one waiting in line costs nothing).
  const pays = running && stopPays;
  const asksFirst = !!stopsOthers || pays;
  const [stopAsk, setStopAsk] = useState(false);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  // The tip under the box explains whichever control was touched last.
  const [explain, setExplain] = useState<"model" | "effort" | "ask">("model");
  // "Ask me first" for changes: off until the player ticks it, then as they left it (remembered for the account).
  const [askPick, setAskPick] = useState<boolean | null>(null);
  const askFirst = askPick ?? me?.askFirst?.edit ?? false;
  const fallback: ModelChoice = kind === "new" && allowed.includes("smart") ? "smart" : "fast";
  const chosen: ModelChoice = picked && allowed.includes(picked) ? picked : fallback;
  // While questions are open (2026-11-04) what is sent answers them, on the AI and effort they were asked on: one AI and
  // one price on the page (the card's), so the picker, the effort and the cost step aside.
  const model: ModelChoice = answering?.model ?? chosen;
  const sendEffort: Effort = answering?.effort ?? effort;
  const est = estimates[model];
  // Past the account's credits or Free's day, said before Send (lib/capWarning.ts); someone else's game: their credits, not known here.
  const cap = paidBy ? null : capWarning(est, me?.credits, paddleOn);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelKind | null>(null);
  // The API's sentence for a panel (a member's: in the owner's terms, so it is shown as it is).
  const [panelText, setPanelText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The chat line that set the icon: said in the tip line until the box changes.
  const [iconSet, setIconSet] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // The pictures in the box (Pictures.tsx): attached with the picture button, pasted, or dropped on the composer.
  const tray = usePictureTray(setError);
  const drop = usePictureDrop(tray, true);

  // An idea from the chat goes into the box (after what is there: one message, one charge); the caret waits at its
  // end, ready to send or to change first.
  const [took, setTook] = useState(0);
  if (prefill && prefill.n !== took) {
    setTook(prefill.n);
    setText(prefill.model ? prefill.text : withIdea(text, prefill.text));
    if (prefill.model) {
      setPicked(prefill.model);
      setExplain("model");
    }
    setError(null);
    setAsk(null);
  }
  useEffect(() => {
    const el = box.current;
    if (!el || !took) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [took]);
  // The stop's one tap brings that message's pictures back with its words, in place of the box's own (once a tap: each
  // tap is a new prefill).
  const restore = tray.restore;
  const again = prefill?.model ? prefill : null;
  useEffect(() => {
    if (again) restore(again.images ?? []);
  }, [again, restore]);
  // An asset's Change it: its picture joins the box's pictures through the tray, the same way in as a dropped file.
  const add = tray.add;
  const attach = prefill?.files?.length ? prefill : null;
  useEffect(() => {
    if (attach?.files) add(attach.files);
  }, [attach, add]);

  const send = async (confirm = false) => {
    const t = text.trim();
    if (!t) {
      box.current?.focus();
      return;
    }
    // "Use this picture as the icon": set it, no AI (the owner's; a member is told it is the owner's).
    if (onIcon !== undefined && !answering && picturesAsIcon(t)) {
      setAsk(null);
      if (!onIcon) return setError(gameIcon.ownerOnly);
      if (tray.items.length !== 1) return setError(gameIcon.onePicture);
      setBusy(true);
      setError(null);
      try {
        const [picture] = tray.items;
        const [imageId] = await tray.ids();
        await onIcon(imageId);
        setText("");
        tray.remove(picture.key); // made into the icon: the picture waiting to be sent goes
        setIconSet(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    // An answer to open questions goes on the AI and effort they were asked on: its price was agreed when the idea was sent.
    if (!confirm && est?.needsConfirm && !answering) {
      setAsk(`This could cost up to ${estimateWord(est.high, true)}. Send it?`);
      return;
    }
    setBusy(true);
    setError(null);
    setAsk(null);
    setPanel(null);
    try {
      // Pictures still on their way are waited for: Send says it is busy meanwhile.
      await onSend(t, model, sendEffort, confirm, await tray.ids(), !answering && askFirst);
      setText("");
      tray.clear();
    } catch (e) {
      if (e instanceof ApiFailure && e.code === "needs_confirm") {
        setAsk(e.message); // the API's own numbers win over the estimate shown here
      } else if (e instanceof ApiFailure && PANELS.includes(e.code as PanelKind) && !/going now/.test(e.message)) {
        // Out of credits (not "your build going now may need them": that one is just a wait).
        setPanel(e.code as PanelKind);
        setPanelText(e.message);
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  // A build that ended or changed hands meanwhile takes its question with it.
  const about = going ? `${stopsOthers ?? ""}|${pays}` : null;
  const [askedFor, setAskedFor] = useState(about);
  if (askedFor !== about) {
    setAskedFor(about);
    setStopAsk(false);
  }
  const stop = async (sure = false) => {
    if (asksFirst && !sure) {
      setStopAsk(true);
      return;
    }
    setStopAsk(false);
    setBusy(true);
    setError(null);
    try {
      await onStop();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!going && !busy && !exporting && ask === null) void send();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!going && !busy && !exporting && ask === null) void send();
    }
  };

  // Your own plan's payment, not the owner's: said in your own games only.
  const pastDue = !paidBy && me?.billing?.status === "past_due" && me.plan !== "free";

  return (
    <form className="composer" onSubmit={submit} noValidate {...drop.zone}>
      {pastDue && (
        <Strip
          field
          kind="past-due"
          role="status"
          action={
            <ButtonLink href="/billing" look="quiet" size="small">
              Update card
            </ButtonLink>
          }
        >
          Your {me.billing?.periodEndsAt ? `${dayOf(me.billing.periodEndsAt)} ` : ""}payment for {planName[me.plan]} didn&apos;t go through. Update your card and Paddle
          will try again for up to 30 days. You keep your credits until a day after your period ends; no new ones until a payment goes through.
        </Strip>
      )}
      {ask && (
        <Ask
          text={ask}
          actions={
            <>
              <Button size="small" onClick={() => void send(true)}>
                Send it
              </Button>
              <Button look="quiet" size="small" onClick={() => setAsk(null)}>
                Not now
              </Button>
            </>
          }
        />
      )}
      {panel && <CreditPanel kind={panel} me={me} backTo={backTo} owners={paidBy ? { name: paidBy, text: panelText ?? "" } : null} onClose={() => setPanel(null)} />}
      {stopAsk && going && asksFirst && (
        <Ask
          text={playable && pays ? early.stopAsk(paidBy) : stopsOthers ? together.stopAsk(stopsOthers, pays) : together.stopOwnAsk(paidBy)}
          actions={
            <>
              <Button look="ink" size="small" busy={busy} onClick={() => void stop(true)}>
                {together.stopIt}
              </Button>
              <Button look="quiet" size="small" autoFocus onClick={() => setStopAsk(false)}>
                {together.keepBuilding}
              </Button>
            </>
          }
        />
      )}
      {/* A change building: tell me when it's ready? (a first build asks on the stage, beside its progress). */}
      {going && kind === "edit" && <NotifyAsk tone="paper" playable={playable} />}
      {error && <ErrorLine>{error}</ErrorLine>}
      <TextArea
        id="say"
        ref={box}
        label={kind === "new" ? "What should the game be?" : "What should change?"}
        labelHidden
        line
        boxClassName="composer__field"
        ringed={drop.over}
        before={<PictureTray tray={tray} disabled={busy} />}
        action={<AddPictures tray={tray} disabled={busy} />}
        onPaste={drop.onPaste}
        grow={160}
        rows={1}
        value={text}
        maxLength={MAX_TEXT}
        cut={PASTE_CUT}
        enterKeyHint="send"
        placeholder={going || exporting ? "Say your next change" : answering ? questions.answerHere : kind === "new" ? "Say what game to make" : "Say what to change"}
        onChange={(e) => {
          setText(e.target.value);
          setIconSet(false);
          if (error) setError(null);
          if (ask) setAsk(null);
        }}
        onKeyDown={onKey}
        describedBy="say-tip"
      />
      <div className="composer__row" data-answering={answering ? "" : undefined}>
        {!answering && (
          <ModelSwitch
            kind={kind}
            value={model}
            onChange={(m) => {
              setPicked(m);
              setExplain("model");
              if (ask) setAsk(null);
            }}
            allowed={allowed}
            disabled={busy || exporting}
            paidBy={paidBy}
          />
        )}
        {stoppable ? (
          <Button look="quiet" size="small" onClick={() => void stop()} busy={busy}>
            <Stop size={16} weight="fill" aria-hidden="true" />
            <span className="composer__label">Stop</span>
          </Button>
        ) : (
          // While questions are open, Build it is the one hot action; Send turns hot once an answer is typed here. While
          // someone else's build goes (pair developing) it waits, as while the game is exported.
          <Button
            type="submit"
            size="small"
            look={answering && !text.trim() ? "quiet" : undefined}
            busy={busy}
            disabled={exporting || going}
            aria-disabled={ask !== null || undefined}
            aria-describedby={!going && cap ? `cap-${kind}` : undefined}
          >
            <ArrowUp size={16} weight="bold" aria-hidden="true" />
            <span className="composer__label">Send</span>
          </Button>
        )}
      </div>
      {/* While questions are open the AI, the effort and the cost are the card's (beside Build it): none here. */}
      {!answering && (
        <div className="composer__foot">
          <EffortSwitch
            name={`effort-${kind}`}
            value={effort}
            onChange={(e) => {
              onEffort(e);
              setExplain("effort");
              if (ask) setAsk(null);
            }}
            disabled={busy || exporting}
          />
          {!going && est && (
            <span className={paidBy ? "composer__cost composer__cost--payer figures" : "composer__cost figures"}>
              {paidBy ? together.cost(estimateCredits(est), paidBy) : estimateText(est)}
            </span>
          )}
          {!going && cap && <CapNote cap={cap} id={`cap-${kind}`} className="composer__cap" />}
          {/* "Ask me first" (2026-11-04), on a line of its own under Effort and the cost. */}
          <Checkbox
            size="small"
            className="composer__ask"
            checked={askFirst}
            disabled={busy || exporting}
            describedBy="say-tip"
            onChange={(on) => {
              setAskPick(on);
              setExplain("ask");
              void saveAskFirst("edit", on);
            }}
          >
            {questions.tick}
          </Checkbox>
        </div>
      )}
      <p id="say-tip" className="composer__tip" aria-live="polite">
        {drop.over ? (
          pictures.drop
        ) : iconSet ? (
          gameIcon.set
        ) : tray.busy ? (
          pictures.uploading(tray.items.filter((p) => p.busy).length)
        ) : exporting ? (
          android.exporting.composer
        ) : othersBuild && going ? (
          queued ? together.othersWait(othersBuild) : together.othersBuild(othersBuild)
        ) : stopsOthers && going ? (
          together.ownersTip(stopsOthers, pays)
        ) : queued ? (
          [queue && tooLong(queue) ? inLine.long(whenParts(queue.leavesAt).time) : inLine.composer, queue?.lane === "free" ? inLine.paidFirst : null].filter(Boolean).join(" ")
        ) : running ? (
          "Building now. You can type your next change and send it when this one is done."
        ) : est && balance && balance.available < est.low ? (
          <>
            Not enough credits for {model === "fast" ? "this" : "this on " + model.charAt(0).toUpperCase() + model.slice(1)}.
            {/* With billing off there are no credits to get (/billing only says nothing is on sale), so no link. */}
            {paddleOn && (
              <>
                {" "}
                <TextLink href="/billing">Get more</TextLink>
              </>
            )}
          </>
        ) : est && balance?.todayLeft != null && balance.todayLeft < est.low ? (
          "Today's free credits are used up. More tomorrow."
        ) : answering ? (
          questions.answerTip(`${modelNames[answering.model]}${answering.effort !== "medium" ? `, ${answering.effort} effort` : ""}`)
        ) : explain === "ask" ? (
          questions.tickTip(askFirst)
        ) : explain === "effort" ? (
          effortLine(effort)
        ) : (
          modelLine(kind, model, allowed, paidBy)
        )}
      </p>
    </form>
  );
}

/**
 * Out of credits, in the ask panel's style (docs/payments-design.md §8): what happened, when more
 * come, and the one or two ways to go on now. Its buttons deep-link to the checkout and back here.
 * With billing off (no Paddle token in this build) nothing can be bought: what happened and when more come, then the
 * pricing page's words (`NotOnSale`: paid plans or packs aren't on sale yet; in the closed beta, write to us), no button.
 */
function CreditPanel({
  kind,
  me,
  backTo,
  owners = null,
  onClose,
}: {
  kind: PanelKind;
  me: Me | null;
  backTo: string;
  /** Someone else's game: its owner's name and the API's sentence, in the owner's terms. */
  owners?: { name: string; text: string } | null;
  onClose: () => void;
}) {
  const plan = me?.plan ?? "free";
  const billing = me?.billing;
  const medium = planFacts("medium");
  const getMedium = (
    <ButtonLink href={checkoutHref("plan:medium", backTo)} size="small">
      Get Medium, {usd(medium.price)} a month
    </ButtonLink>
  );
  let text: ReactNode;
  let actions: ReactNode = null;
  if (owners) {
    // Someone else's game (pair developing): its owner's credits, said in the API's words, the paused builds' wait as the
    // site says waits (never a UTC clock); nothing to buy here.
    text = kind === "free_paused" ? together.paused(owners.name, untilUtcMidnight()) : owners.text;
  } else if (kind === "billing_hold") {
    text = withAddresses(HOLD_LINE);
  } else if (kind === "free_paused") {
    const paused = `Free builds are paused; they start again ${untilUtcMidnight()}: today's free allowance is used up across TypePlay.`;
    if (!paddleOn) {
      text = (
        <>
          {paused} <NotOnSale free={false} />
        </>
      );
    } else {
      text = `${paused} Get a plan to keep going.`;
      actions = (
        <ButtonLink href="/billing?change=1" size="small">
          Get a plan
        </ButtonLink>
      );
    }
  } else if (kind === "daily_limit") {
    const more = `Today's ${me?.credits.todayLimit ?? siteCredits.freePerDay} free credits are used. More ${untilUtcMidnight()}`;
    if (!paddleOn) {
      text = (
        <>
          {more}. <NotOnSale free={false} />
        </>
      );
    } else {
      text = `${more}, or get Medium: no daily cap.`;
      actions = getMedium;
    }
  } else if (plan === "free") {
    const used = `You've used this month's free credits. ${siteCredits.freePerMonth} more arrive ${billing?.freeRefillAt ? `on ${dayOf(billing.freeRefillAt)}` : "next month"}.`;
    if (!paddleOn) {
      text = (
        <>
          {used} <NotOnSale free={false} />
        </>
      );
    } else {
      text = `${used} Or get Medium: ${medium.credits} credits a month, Smart and Best, no daily cap.`;
      actions = getMedium;
    }
  } else if (!paddleOn) {
    const until = billing?.periodEndsAt && billing.status === "active" ? ` until ${dayOf(billing.periodEndsAt)}` : "";
    text = (
      <>
        You&apos;re out of credits{until}. <NotOnSale pack free={false} />
      </>
    );
  } else {
    const above = planAbove(plan);
    const until = billing?.periodEndsAt && billing.status === "active" ? ` until ${dayOf(billing.periodEndsAt)}` : "";
    text = `You're out of credits${until}. Add ${pack.credits} for ${usd(pack.price)} now${above ? `, or move up to ${planName[above]} (${planFacts(above).credits.toLocaleString("en-US")} a month)` : ""}.`;
    actions = (
      <>
        <ButtonLink href={checkoutHref("pack", backTo)} size="small">
          Add {pack.credits} credits, {usd(pack.price)}
        </ButtonLink>
        {above && (
          <ButtonLink href="/billing?change=1" look="quiet" size="small">
            Upgrade
          </ButtonLink>
        )}
      </>
    );
  }
  return (
    <Ask
      className="credit-panel"
      panel={kind}
      text={text}
      actions={
        <>
          {actions}
          <Button look="quiet" size="small" onClick={onClose}>
            Not now
          </Button>
        </>
      }
    />
  );
}
