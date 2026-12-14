"use client";

import { useState } from "react";
import type { AppStoreCategory, AppStoreProgress, AppStoreState } from "@typeplay/shared";
import { emailOk, httpsOk, useTyped } from "@/components/app/play/TextStep";
import { Address, withAddresses } from "@/components/ui/Address";
import { Checkbox } from "@/components/ui/Checkbox";
import { CheckLines } from "@/components/ui/CheckLines";
import { CopyButton } from "@/components/ui/CopyButton";
import { Select, TextArea, TextField } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { TextButton } from "@/components/ui/TextButton";
import { TextLink } from "@/components/ui/TextLink";
import { APP_NAME_MAX, appstore, CATEGORIES, DESCRIPTION_MAX, DEVELOPER_MAX, EMAIL_MAX, KEYWORDS_BYTES, PROMO_MAX, REVIEW_NOTES_MAX, SUBTITLE_MAX, URL_MAX } from "@/content/appstore";
import type { Save } from "./useAppStoreSave";

type Listing = AppStoreProgress["listing"];
const TYPING_MS = 700;
const bytes = (v: string) => new TextEncoder().encode(v).length;
const CATEGORY_IDS = Object.keys(CATEGORIES) as AppStoreCategory[];
/** The check lines that belong under the texts. */
const TEXT_CHECKS = ["name", "subtitle", "promo", "description", "keywords"];

/** Step 6's texts: the App Store name, subtitle, promotional text, description and keywords (drafted by code until
 * edited, with Back to the draft), the categories, contact email, the developer's name, support URL, the privacy policy
 * (filled in, to copy, or TypePlay's hosted page) and the notes for App Review. Typed words save themselves. */
export function ListingTexts({ state, save }: { state: AppStoreState; save: Save }) {
  const t = appstore.listing;
  const l = state.progress.listing;
  const d = state.draft;
  const change = (part: Partial<Listing>, typing = false) => save({ listing: part }, { delay: typing ? TYPING_MS : 0 });

  const name = useTyped(l.name ?? d.name);
  const subtitle = useTyped(l.subtitle ?? d.subtitle);
  const promo = useTyped(l.promo ?? d.promo);
  const description = useTyped(l.description ?? d.description);
  const keywords = useTyped(l.keywords ?? d.keywords);
  const notes = useTyped(l.reviewNotes ?? d.reviewNotes);
  const email = useTyped(l.email ?? "");
  const developer = useTyped(l.developer ?? "");
  const support = useTyped(l.supportUrl ?? "");
  const privacy = useTyped(l.privacyUrl ?? "");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  const lines = state.checks.filter((c) => TEXT_CHECKS.includes(c.id) && (c.status === "fail" || c.status === "warn"));
  const page = state.privacyPage;
  const hostedReady = !!(l.developer?.trim() && l.email?.trim());

  type Drafted = "name" | "subtitle" | "promo" | "description" | "keywords" | "reviewNotes";
  const toDraft = (field: Drafted, typed: ReturnType<typeof useTyped>, draft: string) =>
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
  /** A drafted field: kept as typed while edited, saved 700 ms after the last key. */
  const typedProps = (field: Drafted, typed: ReturnType<typeof useTyped>) => ({
    value: typed.text,
    onFocus: typed.focus,
    onBlur: () => typed.blur(),
    onChange: (e: { target: { value: string } }) => {
      typed.set(e.target.value);
      change({ [field]: e.target.value }, true);
    },
  });
  /** A URL field: only a whole https address is saved; a half-typed one stays as typed with the line saying why. */
  const urlField = (field: "supportUrl" | "privacyUrl", typed: ReturnType<typeof useTyped>, setError: (e: string | null) => void) => ({
    value: typed.text,
    onFocus: typed.focus,
    onBlur: () => {
      const bad = !!typed.text.trim() && !httpsOk(typed.text.trim());
      setError(bad ? t.badUrl : null);
      typed.blur(bad);
    },
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value;
      typed.set(v);
      if (!v.trim() || httpsOk(v.trim())) {
        setError(null);
        change({ [field]: v.trim() || null }, true);
      }
    },
  });

  return (
    <section className="playwiz__part" aria-labelledby="as-texts">
      <h3 id="as-texts" className="playwiz__h3">
        {t.textsTitle}
      </h3>
      <p className="playwiz__text">{t.draftLine}</p>

      <div className="ident__field playwiz__mid">
        <TextField id="as-name" label={t.name.label} hint={t.name.hint} maxLength={APP_NAME_MAX} autoComplete="off" count={{ from: 0, max: APP_NAME_MAX, full: t.name.full }} {...typedProps("name", name)} />
        {toDraft("name", name, d.name)}
      </div>
      <div className="ident__field playwiz__mid">
        <TextField id="as-subtitle" label={t.subtitle.label} hint={t.subtitle.hint} maxLength={SUBTITLE_MAX} autoComplete="off" count={{ from: 0, max: SUBTITLE_MAX, full: t.subtitle.full }} {...typedProps("subtitle", subtitle)} />
        {toDraft("subtitle", subtitle, d.subtitle)}
      </div>
      <div className="ident__field playwiz__wide">
        <TextArea id="as-promo" label={t.promo.label} hint={t.promo.hint} maxLength={PROMO_MAX} rows={3} grow={720} line={false} autoComplete="off" count={{ from: 0, max: PROMO_MAX, full: t.promo.full }} {...typedProps("promo", promo)} />
        {toDraft("promo", promo, d.promo)}
      </div>
      <div className="ident__field playwiz__wide">
        <TextArea id="as-description" label={t.description.label} hint={t.description.hint} maxLength={DESCRIPTION_MAX} rows={8} grow={480} line={false} count={{ from: 0, max: DESCRIPTION_MAX, full: t.description.full }} {...typedProps("description", description)} />
        {toDraft("description", description, d.description)}
      </div>
      <div className="ident__field playwiz__wide">
        {/* Apple counts keywords in bytes (an accented letter takes two), so the count under it does too. */}
        <TextArea
          id="as-keywords"
          label={t.keywords.label}
          hint={t.keywords.hint}
          maxLength={KEYWORDS_BYTES}
          rows={2}
          grow={480}
          line={false}
          autoComplete="off"
          autoCapitalize="off"
          enterKeyHint="done"
          count={{ from: 0, max: KEYWORDS_BYTES, full: t.keywords.full, of: bytes, unit: { one: "byte", many: "bytes" } }}
          {...typedProps("keywords", keywords)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (matchMedia("(pointer: coarse)").matches) e.currentTarget.blur();
          }}
          onChange={(e) => {
            // One line for Apple: a pasted line break becomes a comma; past 100 bytes it isn't taken.
            const v = e.target.value.replace(/[\r\n]+/g, ",");
            if (bytes(v) > KEYWORDS_BYTES) return;
            keywords.set(v);
            change({ keywords: v }, true);
          }}
        />
        {toDraft("keywords", keywords, d.keywords)}
      </div>

      {lines.length > 0 && <CheckLines lines={lines.map((c) => ({ id: c.id, status: c.status, text: withAddresses(c.text) }))} />}

      <div className="playwiz__pair">
        <div className="ident__field">
          <Select id="as-category" label={t.category.label} hint={t.category.hint} value={l.category ?? d.category} onChange={(e) => change({ category: e.target.value as AppStoreCategory })}>
            {CATEGORY_IDS.map((c) => (
              <option key={c} value={c}>
                {CATEGORIES[c]}
              </option>
            ))}
          </Select>
        </div>
        <div className="ident__field">
          <Select id="as-category2" label={t.category2.label} hint={t.category2.hint} value={l.category2 ?? ""} onChange={(e) => change({ category2: (e.target.value || null) as AppStoreCategory | null })}>
            <option value="">{t.category2.none}</option>
            {CATEGORY_IDS.filter((c) => c !== (l.category ?? d.category)).map((c) => (
              <option key={c} value={c}>
                {CATEGORIES[c]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="ident__field playwiz__wide">
        <TextField
          id="as-email"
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
          id="as-developer"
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
      <p className="figures playwiz__meta">{t.copyright(d.copyright)}</p>

      <div className="ident__field playwiz__wide">
        <TextField id="as-support" type="url" label={t.support.label} hint={t.support.hint} error={supportError} maxLength={URL_MAX} inputMode="url" autoComplete="url" placeholder="https://" {...urlField("supportUrl", support, setSupportError)} />
        {page?.live && l.hostedPrivacy && l.supportUrl !== page.url && (
          <>
            <TextButton
              look="standalone"
              onClick={() => {
                support.set(page.url);
                setSupportError(null);
                change({ supportUrl: page.url });
              }}
            >
              {t.support.usePrivacy}
            </TextButton>
            <p className="field-hint">{t.support.usePrivacyNote}</p>
          </>
        )}
      </div>

      <section className="playwiz__part" aria-labelledby="as-privacy">
        <h4 id="as-privacy" className="playwiz__h4">
          {t.privacy.title}
        </h4>
        <p className="playwiz__text">{t.privacy.why}</p>
        <p className="playwiz__text">{t.privacy.filled}</p>
        <Panel className="playwiz__policy" role="region" aria-label={t.privacy.title} tabIndex={0}>
          {d.privacy.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{withAddresses(p)}</p>
          ))}
        </Panel>
        <CopyButton value={d.privacy} label={t.privacy.copy} what={t.privacy.copyWhat} />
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
        {!(page && l.hostedPrivacy) && (
          <div className="ident__field playwiz__wide">
            <TextField id="as-privacy-url" type="url" label={page ? t.privacy.url.own : t.privacy.url.label} hint={t.privacy.url.hint} error={privacyError} maxLength={URL_MAX} inputMode="url" autoComplete="url" placeholder="https://" {...urlField("privacyUrl", privacy, setPrivacyError)} />
          </div>
        )}
      </section>

      <div className="ident__field playwiz__wide">
        <TextArea id="as-notes" label={t.reviewNotes.label} hint={t.reviewNotes.hint} maxLength={REVIEW_NOTES_MAX} rows={6} grow={480} line={false} count={{ from: 0, max: REVIEW_NOTES_MAX, full: t.reviewNotes.full }} {...typedProps("reviewNotes", notes)} />
        {toDraft("reviewNotes", notes, d.reviewNotes)}
      </div>
    </section>
  );
}
