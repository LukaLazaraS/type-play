// The admin panel's visits: Cloudflare's own zone analytics for typeplay.app (GraphQL Analytics API, httpRequests1dGroups),
// read on the server with a token that may only read analytics (CLOUDFLARE_ANALYTICS_TOKEN). No cookie and no tracker on
// the site: these are the numbers Cloudflare counts at its edge. Visitors are Cloudflare's daily unique addresses added up
// over the days (a visitor on two days counts twice). Kept 10 minutes in memory.
import type { AdminTriple, AdminVisits } from "@typeplay/shared";
import { config } from "../env.js";

const API = "https://api.cloudflare.com/client/v4";
const CACHE_MS = 10 * 60_000;
export const ANALYTICS_SETUP =
  "Cloudflare → profile icon → My Profile → API Tokens → Create Token → Create Custom Token: name typeplay-analytics; " +
  "permissions Zone · Analytics · Read and Zone · Zone · Read; zone resources Include · Specific zone · typeplay.app → " +
  "Continue → Create Token. Put it in the root .env as CLOUDFLARE_ANALYTICS_TOKEN, then node deploy/deploy.mjs api.";

let cache: { at: number; value: AdminVisits } | null = null;

type Day = { dimensions: { date: string }; sum: { pageViews: number; requests: number; countryMap: { clientCountryName: string; requests: number }[] }; uniq: { uniques: number } };

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    headers: { authorization: `Bearer ${config.cloudflareAnalytics.token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  return (await res.json()) as T;
}

export async function visits(now = new Date()): Promise<AdminVisits> {
  if (!config.cloudflareAnalytics.token) return { connected: false, setup: ANALYTICS_SETUP };
  if (cache && now.getTime() - cache.at < CACHE_MS) return cache.value;
  let value: AdminVisits;
  try {
    const zones = await call<{ success: boolean; result?: { id: string }[] }>(`/zones?name=${encodeURIComponent(config.cloudflareAnalytics.zone)}`);
    const zone = zones.result?.[0]?.id;
    if (!zones.success || !zone) throw new Error("the token can't see the zone (it needs Zone · Zone · Read)");
    const since = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
    const query = `query($z:String!,$d:Date!){viewer{zones(filter:{zoneTag:$z}){httpRequests1dGroups(limit:31,filter:{date_geq:$d}){dimensions{date} sum{pageViews requests countryMap{clientCountryName requests}} uniq{uniques}}}}}`;
    const r = await call<{ data?: { viewer: { zones: { httpRequests1dGroups: Day[] }[] } }; errors?: { message: string }[] | null }>("/graphql", {
      method: "POST",
      body: JSON.stringify({ query, variables: { z: zone, d: since } }),
    });
    if (r.errors?.length) throw new Error(r.errors[0].message.includes("permission") ? "the token can't read analytics (it needs Zone · Analytics · Read)" : r.errors[0].message.slice(0, 200));
    const days = r.data?.viewer.zones[0]?.httpRequests1dGroups ?? [];
    const today = now.toISOString().slice(0, 10);
    const week = new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
    const sum = (pick: (d: Day) => number): AdminTriple => ({
      day: days.filter((d) => d.dimensions.date === today).reduce((n, d) => n + pick(d), 0),
      week: days.filter((d) => d.dimensions.date >= week).reduce((n, d) => n + pick(d), 0),
      month: days.reduce((n, d) => n + pick(d), 0),
    });
    const countries = new Map<string, number>();
    for (const d of days) for (const c of d.sum.countryMap) countries.set(c.clientCountryName, (countries.get(c.clientCountryName) ?? 0) + c.requests);
    value = {
      connected: true,
      visitors: sum((d) => d.uniq.uniques),
      pageViews: sum((d) => d.sum.pageViews),
      countries: [...countries].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([country, requests]) => ({ country, requests })),
    };
  } catch (e) {
    value = { connected: false, setup: ANALYTICS_SETUP, error: (e as Error).message };
  }
  cache = { at: now.getTime(), value };
  return value;
}
