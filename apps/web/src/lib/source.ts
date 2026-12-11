// Where a visitor came from (the admin panel's marketing page, 2026-12-11): the first visit's utm_source or ref, else the
// referring site's host ("google.com"), kept in this browser (first touch wins) and sent once after sign-in; the API keeps
// it only on an account made within the day. No cookie, nothing sent before sign-in, no visitor id. This file is in every
// build (the root layout notes the source), so it carries no API or sign-in code: the app's GalleryAsks sends it.
export const SOURCE_KEY = "typeplay.source";
export const SOURCE_SENT = "typeplay.source.sent";
const KEY = SOURCE_KEY;
const clean = (s: string | null) => {
  const v = (s ?? "").trim().toLowerCase().replace(/^www\./, "").slice(0, 60);
  return /^[a-z0-9][a-z0-9._-]*$/.test(v) ? v : null;
};

/** On every page load: the first source this browser saw, if none is kept yet. */
export function noteSource() {
  try {
    if (localStorage.getItem(KEY)) return;
    const params = new URLSearchParams(location.search);
    let from = clean(params.get("utm_source")) ?? clean(params.get("ref"));
    if (!from && document.referrer) {
      const host = new URL(document.referrer).hostname;
      if (host !== location.hostname) from = clean(host);
    }
    if (from) localStorage.setItem(KEY, from);
  } catch {
    // storage off, or a referrer that isn't a URL: no source
  }
}
