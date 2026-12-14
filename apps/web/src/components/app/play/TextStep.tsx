"use client";

import { useState } from "react";
import type { PlayCategory, PlayProgress, PlayState } from "@typeplay/shared";
import { Address, withAddresses } from "@/components/ui/Address";
import { Checkbox } from "@/components/ui/Checkbox";
import { CheckLines } from "@/components/ui/CheckLines";
import { CopyButton } from "@/components/ui/CopyButton";
import { Select, TextArea, TextField } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { CATEGORIES, DEVELOPER_MAX, EMAIL_MAX, FULL_MAX, play, PRIVACY_URL_MAX, SHORT_MAX, TITLE_MAX } from "@/content/play";
import type { Save } from "./usePlaySave";

type Listing = PlayProgress["listing"];
/** Typed words wait this long before they are saved (and at once when the field is left or the page hidden). */
const TYPING_MS = 700;
/** The API's own rules (apps/server/src/play/logic.ts `httpsUrlAt`, `emailAt`), so only what it takes is sent: a refused
 * save would put the field back. The App Store wizard's texts take the same rules. */
export const httpsOk = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") && !/^[\d.]+$/.test(u.hostname) && !/\.pdf$/i.test(u.pathname);
  } catch {
    return false;
  }
};
const EMAIL_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\.]{2,}$/;
export const emailOk = (v: string) => EMAIL_RE.test(v) && !/\.\./.test(v);

/**
 * The words in one field as typed: kept here while the field is being edited, so the API's answer to an earlier save (or
 * a trimmed copy of it) never moves the caret; taken from the API again whenever the field is not being edited.
 */
export function useTyped(server: string) {
  const [text, setText] = useState(server);
  const [editing, setEditing] = useState(false);
  const [seen, setSeen] = useState(server);
  if (server !== seen) {
    setSeen(server);
    if (!editing) setText(server);
  }
  return {
    text,
    set: setText,
    focus: () => setEditing(true),
    /** `keep`: words the API wouldn't take stay as typed. */
    blur: (keep = false) => {
      setEditing(false);
      if (!keep) setText(server);
    },
  };
}

/** The listing's text fields that a check line belongs under. */
const FIELD_CHECKS = ["title", "short", "full", "words"] as const;

/** Step 5: the name, the short and full descriptions (drafted by code until edited), the category, the contact email and
 * the privacy policy: the filled text to copy with the Google Sites steps, its address, or TypePlay's page. */
export function TextStep({ state, save }: { state: PlayState; save: Save }) {
  const t = play.text;
  const l = state.progress.listing;
  const d = state.draft;
  const change = (part: Partial<Listing>, typing = false) => save({ listing: part }, { delay: typing ? TYPING_MS : 0 });

  const title = useTyped(l.title ?? d.title);
  const short = useTyped(l.short ?? d.short);
  const full = useTyped(l.full ?? d.full);
  const email = useTyped(l.email ?? "");
  const developer = useTyped(l.developer ?? "");
  const url = useTyped(l.privacyUrl ?? "");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const lines = state.checks.filter((c) => (FIELD_CHECKS as readonly string[]).includes(c.id) && (c.status === "fail" || c.status === "warn"));
  const page = state.privacyPage;
  const hostedReady = !!(l.developer?.trim() && l.email?.trim());

  /** A field the owner edited: a way back to the draft (null follows the game again). */
  const toDraft = (field: "title" | "short" | "full", typed: ReturnType<typeof useTyped>, draft: string) =>
    l[field] !== null && (
      <TextButton
        look="standalone"
        onClick={() => {
          typed.set(draft);
          change({ [field]: null });
        }}
      >
        {t.toDraft}
      </TextButton>
    );

  return (
    <>
      <p className="playwiz__text">{t.draftLine}</p>

      <div className="ident__field playwiz__mid">
        <TextField
          id="play-title"
          label={t.title.label}
          hint={t.title.hint}
          value={title.text}
          maxLength={TITLE_MAX}
          autoComplete="off"
          count={{ from: 0, max: TITLE_MAX, full: t.title.full }}
          onFocus={title.focus}
          onBlur={() => title.blur()}
          onChange={(e) => {
            title.set(e.target.value);
            change({ title: e.target.value }, true);
          }}
        />
        {toDraft("title", title, d.title)}
      </div>

      <div className="ident__field playwiz__wide">
        {/* Lines enough for all 80 letters on a 320px phone (tester r1 m8: one line showed about 35), and room for all of
            them at 200% text on a 280px one (about 600px); still one line of text for Play, so Enter and pasted line
            breaks become spaces. */}
        <TextArea
          id="play-short"
          label={t.short.label}
          hint={t.short.hint}
          value={short.text}
          maxLength={SHORT_MAX}
          rows={2}
          grow={720}
          line={false}
          autoComplete="off"
          enterKeyHint="done"
          count={{ from: 0, max: SHORT_MAX, full: t.short.full }}
          onFocus={short.focus}
          onBlur={() => short.blur()}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            // The phone keyboard's "done" key closes the keyboard, as it says; a computer's Enter just adds nothing.
            if (matchMedia("(pointer: coarse)").matches) e.currentTarget.blur();
          }}
          onChange={(e) => {
            const v = e.target.value.replace(/[\r\n]+/g, " ");
            short.set(v);
            change({ short: v }, true);
          }}
        />
        {toDraft("short", short, d.short)}
      </div>

      <div className="ident__field playwiz__wide">
        <TextArea
          id="play-full"
          label={t.full.label}
          hint={t.full.hint}
          value={full.text}
          maxLength={FULL_MAX}
          rows={8}
          grow={480}
          line={false}
          count={{ from: 0, max: FULL_MAX, full: t.full.full }}
          onFocus={full.focus}
          onBlur={() => full.blur()}
          onChange={(e) => {
            full.set(e.target.value);
            change({ full: e.target.value }, true);
          }}
        />
        {toDraft("full", full, d.full)}
      </div>

      {lines.length > 0 && (
        <section className="playwiz__part" aria-labelledby="play-words">
          <h3 id="play-words" className="playwiz__h3">
            {t.words}
          </h3>
          <CheckLines lines={lines.map((c) => ({ id: c.id, status: c.status, text: c.text }))} />
        </section>
      )}

      <div className="ident__field">
        <Select id="play-category" label={t.category.label} hint={t.category.hint} value={l.category ?? d.category} onChange={(e) => change({ category: e.target.value as PlayCategory })}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>

      <div className="ident__field playwiz__wide">
        <TextField
          id="play-email"
          type="email"
          label={t.email.label}
          hint={t.email.hint}
          value={email.text}
          maxLength={EMAIL_MAX}
          autoComplete="email"
          inputMode="email"
          error={emailError}
          onFocus={email.focus}
          onBlur={() => {
            const v = email.text.trim();
            const bad = !!v && !emailOk(v);
            setEmailError(bad ? t.email.bad : null);
            // A half-typed address stays as typed, with the line saying why it isn't saved.
            email.blur(bad);
          }}
          onChange={(e) => {
            const v = e.target.value;
            email.set(v);
            if (!v.trim() || emailOk(v.trim())) {
              setEmailError(null);
              change({ email: v.trim() || null }, true);
            }
          }}
        />
      </div>

      <div className="ident__field playwiz__mid">
        <TextField
          id="play-developer"
          label={t.developer.label}
          hint={t.developer.hint}
          value={developer.text}
          maxLength={DEVELOPER_MAX}
          autoComplete="name"
          onFocus={developer.focus}
          onBlur={() => developer.blur()}
          onChange={(e) => {
            developer.set(e.target.value);
            change({ developer: e.target.value.trim() || null }, true);
          }}
        />
      </div>

      <section className="playwiz__part" aria-labelledby="play-privacy">
        <h3 id="play-privacy" className="playwiz__h3">
          {t.privacy.title}
        </h3>
        <p className="playwiz__text">{t.privacy.why}</p>
        <p className="playwiz__text">{t.privacy.filled}</p>
        <Panel className="playwiz__policy" role="region" aria-label={t.privacy.title} tabIndex={0}>
          {d.privacy.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{withAddresses(p)}</p>
          ))}
        </Panel>
        <CopyButton value={d.privacy} label={t.privacy.copy} what={t.privacy.copyWhat} />

        <h4 className="playwiz__h4">{t.privacy.sitesTitle}</h4>
        <ol className="playwiz__list">
          {t.privacy.sites.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <TextLink href={t.privacy.sitesHref} newTab standalone>
          {t.privacy.sitesLink}
        </TextLink>

        <div className="ident__field playwiz__wide">
          <TextField
            id="play-privacy-url"
            type="url"
            label={t.privacy.url.label}
            hint={t.privacy.url.hint}
            error={urlError}
            value={url.text}
            maxLength={PRIVACY_URL_MAX}
            inputMode="url"
            autoComplete="url"
            placeholder="https://"
            onFocus={url.focus}
            onBlur={() => {
              const bad = !!url.text.trim() && !httpsOk(url.text.trim());
              setUrlError(bad ? t.privacy.badUrl : null);
              url.blur(bad);
            }}
            onChange={(e) => {
              const v = e.target.value;
              url.set(v);
              if (!v.trim() || httpsOk(v.trim())) {
                setUrlError(null);
                change({ privacyUrl: v.trim() || null }, true);
              }
            }}
          />
        </div>

        {page && (
          <Panel className="playwiz__box">
            <Checkbox checked={l.hostedPrivacy} onChange={(on) => change({ hostedPrivacy: on })} wholeNote note={withAddresses(t.privacy.hosted.text)}>
              {t.privacy.hosted.label}
            </Checkbox>
            {l.hostedPrivacy &&
              (page.live ? (
                <div className="playwiz__paste">
                  <span className="field-hint">{t.privacy.hosted.live}</span>
                  <span className="figures playwiz__value">
                    <Address value={page.url} />
                  </span>
                  <span className="playwiz__paste-actions">
                    <CopyButton value={page.url} what={t.privacy.hosted.copyWhat} />
                    <TextLink href={page.url} newTab standalone>
                      {t.privacy.hosted.open}
                    </TextLink>
                  </span>
                </div>
              ) : (
                <p className="field-hint">{hostedReady ? t.privacy.hosted.soon : t.privacy.hosted.needs}</p>
              ))}
          </Panel>
        )}
      </section>
    </>
  );
}
