"use client";

// The admin panel (/admin, 2026-12-11; apps/server/README.md "Admin panel"): Luka's numbers, every user and game, the
// gallery's order, issues and where sign-ups come from. The API answers only ADMIN_EMAILS; anyone else sees the site's
// "No such screen" here (the gate below), and nothing links to it. Simple on purpose: number tiles and plain rows.
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AdminGalleryAction, AdminGalleryGame, AdminGame, AdminGameRow, AdminIssues, AdminMarketing, AdminOverview, AdminRun, AdminTriple, AdminUser, AdminUserRow } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Callout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { DataRows, type DataRow } from "@/components/ui/DataRows";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { Select } from "@/components/ui/Field";
import { PageWidget } from "@/components/ui/PageWidget";
import { SearchField } from "@/components/ui/SearchField";
import { StatTile, StatTiles } from "@/components/ui/StatTile";
import { TextLink } from "@/components/ui/TextLink";
import { site } from "@/content/site";
import { api } from "@/lib/api";
import { gameIconUrl } from "@/lib/urls";
import { useSession } from "@/lib/session";

// ---- formatting ----
const num = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const dollars = (usd: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");
const playUrl = (buildId: string) => `${site.gamesOrigin}/play.html?g=${encodeURIComponent(buildId)}`;
const GENRES = ["runner", "platformer", "puzzle", "racer", "shooter", "towerdefence", "arcade", "adventure"];
/** "7 days 41 · 30 days 120" under a tile whose figure is today's. */
const rest = (t: AdminTriple, f: (n: number) => string = num) => `7 days ${f(t.week)} · 30 days ${f(t.month)}`;
const Icon = ({ path }: { path: string | null }) =>
  // eslint-disable-next-line @next/next/no-img-element -- a 28px icon from the games origin, as it is
  path ? <img className="admin__icon" src={gameIconUrl(path)} alt="" width={28} height={28} loading="lazy" /> : null;

/** Loads once, and again when `key` changes; `reload` fetches again; `set` replaces the data (a write's answer). */
function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data: T | null; error: string | null; busy: boolean }>({ data: null, error: null, busy: true });
  const [tick, setTick] = useState(0);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    let live = true;
    latest.current().then(
      (data) => live && setState({ data, error: null, busy: false }),
      (e: Error) => live && setState((s) => ({ ...s, error: e.message, busy: false })),
    );
    return () => {
      live = false;
    };
  }, [key, tick]);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, busy: true }));
    setTick((t) => t + 1);
  }, []);
  return { ...state, reload, set: (data: T) => setState({ data, error: null, busy: false }) };
}

/** Typing settles for 250 ms before the list asks again. */
function useSettled(value: string, ms = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

function Loading({ error, children, busy }: { error: string | null; busy: boolean; children: ReactNode }) {
  if (error) return <ErrorLine>{error}</ErrorLine>;
  if (busy && !children) return <p className="admin__muted" aria-busy="true">Loading…</p>;
  return <>{children}</>;
}

// ---- the gate and the tabs ----
const TABS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/games", label: "Games" },
  { href: "/admin/gallery", label: "Gallery" },
  { href: "/admin/issues", label: "Issues" },
  { href: "/admin/marketing", label: "Marketing" },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const [answer, setOk] = useState<boolean | null>(null);
  const signedIn = session.status === "in";
  // Signed out: "No such screen" at once; signed in: what the API says (403 for anyone not in ADMIN_EMAILS).
  const ok = session.status === "loading" ? null : signedIn ? answer : false;
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    api.admin.me().then(
      () => live && setOk(true),
      () => live && setOk(false),
    );
    return () => {
      live = false;
    };
  }, [signedIn]);
  if (ok === null) return <main className="admin" aria-busy="true" />;
  if (!ok)
    return (
      <PageWidget site title="No such screen." lead="That page does not exist, or it moved.">
        <ButtonLink href="/">Back home</ButtonLink>
      </PageWidget>
    );
  return (
    <main className="admin" data-app>
      {/* The tabs read the address (usePathname): a Suspense of their own, so the page itself stays instant. */}
      <Suspense fallback={<nav className="admin__nav" aria-label="Admin" />}>
        <AdminNav />
      </Suspense>
      {children}
    </main>
  );
}

function AdminNav() {
  const path = usePathname();
  const current = TABS.filter((t) => path === t.href || path.startsWith(`${t.href}/`)).at(-1)?.href;
  return (
    <nav className="admin__nav" aria-label="Admin">
      {TABS.map((t) => (
        <ButtonLink key={t.href} href={t.href} size="small" look={t.href === current ? "ink" : "quiet"} aria-current={t.href === current ? "page" : undefined}>
          {t.label}
        </ButtonLink>
      ))}
    </nav>
  );
}

// ---- 1. Overview ----
export function OverviewView() {
  const { data: o, error, busy, reload } = useLoad(() => api.admin.overview(), "");
  return (
    <Loading error={error} busy={busy}>
      {o && <Overview o={o} reload={reload} busy={busy} />}
    </Loading>
  );
}

function Overview({ o, reload, busy }: { o: AdminOverview; reload: () => void; busy: boolean }) {
  const v = o.visits;
  const net = o.income.netCents;
  const margin = (w: keyof AdminTriple) => net[w] / 100 - o.aiSpendUsd[w];
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  return (
    <>
      <Card title="Today" titleId="ov-today" level={1}>
        <p className="admin__muted">
          Today is since 00:00 UTC. Updated {when(o.at)}.{" "}
          <Button size="small" look="quiet" busy={busy} busyLabel="Refreshing…" onClick={reload}>
            Refresh
          </Button>
        </p>
        <StatTiles label="Visits and people">
          {v.connected && v.visitors && v.pageViews ? (
            <>
              <StatTile label="Visitors" value={num(v.visitors.day)} sub={rest(v.visitors)} />
              <StatTile label="Page views" value={num(v.pageViews.day)} sub={rest(v.pageViews)} />
            </>
          ) : (
            <StatTile label="Visitors" value="Off" sub="Cloudflare analytics not connected: see below" tone="warn" />
          )}
          <StatTile label="Sign-ups" value={num(o.signUps.day)} sub={rest(o.signUps)} />
          <StatTile label="Active users" value={num(o.active.day)} sub={`weekly ${num(o.active.week)} · monthly ${num(o.active.month)}`} />
          <StatTile label="Builds started" value={num(o.builds.started.day)} sub={rest(o.builds.started)} />
          <StatTile label="Built" value={num(o.builds.built.day)} sub={rest(o.builds.built)} />
          <StatTile label="Failed builds" value={num(o.builds.failed.day)} sub={rest(o.builds.failed)} tone={o.builds.failed.day > o.builds.built.day ? "warn" : undefined} />
          <StatTile label="Plays" value={num(o.plays.all.day)} sub={rest(o.plays.all)} />
          <StatTile label="Gallery plays" value={num(o.plays.gallery.day)} sub={rest(o.plays.gallery)} />
        </StatTiles>
      </Card>
      <Card title="Money" titleId="ov-money">
        <StatTiles label="Money">
          <StatTile label="Income (before tax)" value={money(o.income.grossCents.day)} sub={rest(o.income.grossCents, money)} />
          <StatTile label="Refunds and chargebacks" value={money(o.income.refundedCents.day)} sub={rest(o.income.refundedCents, money)} />
          <StatTile label="Net" value={money(net.day)} sub={rest(net, money)} />
          <StatTile label="AI spend" value={dollars(o.aiSpendUsd.day)} sub={rest(o.aiSpendUsd, dollars)} />
          <StatTile label="Net minus AI, 30 days" value={dollars(margin("month"))} sub={`margin ${pct(margin("month"), net.month / 100)} · 7 days ${dollars(margin("week"))}`} tone={margin("month") < 0 ? "warn" : undefined} />
          <StatTile label="Credits sold" value={num(o.credits.sold.day)} sub={rest(o.credits.sold)} />
          <StatTile label="Free credits given" value={num(o.credits.free.day)} sub={rest(o.credits.free)} />
          <StatTile label="Credits used" value={num(o.credits.used.day)} sub={rest(o.credits.used)} />
        </StatTiles>
        <DataRows
          label="Income by plan and pack, 30 days"
          columns={[{ label: "Bought (30 days)", wide: true }, { label: "Payments", num: true }, { label: "Income", num: true }]}
          rows={o.incomeBy.map((r) => ({ key: r.what, cells: [r.what, num(r.payments), money(r.cents)] }))}
          empty="No payments in the last 30 days."
        />
      </Card>
      <Card title="Funnel, last 30 days" titleId="ov-funnel">
        <StatTiles label="Funnel">
          <StatTile label="Visitors" value={o.funnel.visitors === null ? "–" : num(o.funnel.visitors)} sub={o.funnel.visitors === null ? "not connected" : "daily uniques added up"} />
          <StatTile label="Signed up" value={num(o.funnel.signUps)} sub={o.funnel.visitors ? `${pct(o.funnel.signUps, o.funnel.visitors)} of visitors` : undefined} />
          <StatTile label="First build" value={num(o.funnel.firstBuild)} sub={`${pct(o.funnel.firstBuild, o.funnel.signUps)} of sign-ups`} />
          <StatTile label="Paid" value={num(o.funnel.paid)} sub={`${pct(o.funnel.paid, o.funnel.signUps)} of sign-ups`} />
        </StatTiles>
        <p className="admin__muted">
          All time: {num(o.totals.users)} users, {num(o.totals.games)} games ({num(o.totals.shared)} shared, {num(o.totals.listed)} in the gallery), paying accounts: {num(o.totals.payers)}.
        </p>
      </Card>
      {!v.connected && (
        <Card title="Visits: not connected" titleId="ov-cf">
          <Callout>{v.error ? `Cloudflare said: ${v.error}. ` : "The API has no Cloudflare analytics token yet. "}</Callout>
          <p className="admin__pre">{v.setup}</p>
        </Card>
      )}
      {v.connected && v.countries && v.countries.length > 0 && (
        <Card title="Countries, 30 days" titleId="ov-countries">
          <DataRows label="Countries" columns={[{ label: "Country", wide: true }, { label: "Requests", num: true }]} rows={v.countries.map((c) => ({ key: c.country, cells: [c.country, num(c.requests)] }))} empty="None yet." />
        </Card>
      )}
      <Card title="Health report, last 24 hours" titleId="ov-health">
        <pre className="admin__pre">{o.health.join("\n")}</pre>
      </Card>
    </>
  );
}

// ---- 2. Users ----
export function UsersView() {
  const [q, setQ] = useState("");
  const settled = useSettled(q);
  const { data, error, busy } = useLoad(() => api.admin.users(settled), settled);
  return (
    <Card title="Users" titleId="users-title" level={1}>
      <div className="admin__bar">
        <SearchField id="users-q" label="Search users by email, name, id or source" placeholder="Email, name, id or source" className="admin__grow" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ("")} />
      </div>
      <Loading error={error} busy={busy}>
        {data && <UserRows users={data} empty={settled ? `No user matches “${settled}”.` : "No users yet."} />}
      </Loading>
    </Card>
  );
}

function UserRows({ users, empty }: { users: AdminUserRow[]; empty: string }) {
  return (
    <DataRows
      label="Users"
      columns={[{ label: "User", wide: true }, { label: "Plan" }, { label: "Credits", num: true }, { label: "Games", num: true }, { label: "Builds", num: true }, { label: "Failed", num: true }, { label: "Paid", num: true }, { label: "Last active" }, { label: "Source" }]}
      rows={users.map((u) => ({
        key: u.id,
        href: `/admin/users/${encodeURIComponent(u.id)}`,
        cells: [u.email, u.plan, num(u.credits), num(u.games), num(u.builds), num(u.failed), money(u.paidCents), when(u.lastActive), u.source ?? "direct"],
      }))}
      empty={empty}
    />
  );
}

export function UserView() {
  const { id } = useParams<{ id: string }>();
  const { data: u, error, busy } = useLoad(() => api.admin.user(id), id);
  return (
    <Loading error={error} busy={busy}>
      {u && <User u={u} />}
    </Loading>
  );
}

function User({ u }: { u: AdminUser }) {
  return (
    <>
      <Card title={u.email} titleId="user-title" level={1}>
        <StatTiles label="The user">
          <StatTile label="Plan" value={u.plan} sub={u.subscription ? `subscription ${u.subscription}` : "no subscription"} tone={u.billingFlag ? "warn" : undefined} />
          <StatTile label="Credits" value={num(u.credits)} />
          <StatTile label="Paid" value={money(u.paidCents)} sub={`${u.payments.length} payments`} />
          <StatTile label="Builds" value={num(u.builds)} sub={`${num(u.failed)} failed`} />
          <StatTile label="Signed up" value={when(u.createdAt)} sub={`from ${u.source ?? "direct"} · last active ${when(u.lastActive)}`} />
        </StatTiles>
        {u.billingFlag && <Callout>Billing flag: {u.billingFlag} (admin flag {u.email} clear).</Callout>}
      </Card>
      <Card title="Games" titleId="user-games">
        <GameRows games={u.gameList} empty="No games." />
      </Card>
      <Card title="Recent runs" titleId="user-runs">
        <RunRows runs={u.runs} empty="No runs yet." />
      </Card>
      <Card title="Payments" titleId="user-pay">
        <DataRows
          label="Payments"
          columns={[{ label: "When", wide: true }, { label: "Kind" }, { label: "Status" }, { label: "Paid", num: true }, { label: "Refunded", num: true }]}
          rows={u.payments.map((p) => ({ key: p.id, cells: [when(p.paidAt), p.kind, p.status, money(p.paidCents), money(p.refundedCents)] }))}
          empty="No payments."
        />
      </Card>
      {u.feedback.length > 0 && (
        <Card title="Feedback they sent" titleId="user-fb">
          <DataRows
            label="Feedback"
            columns={[{ label: "What they said", wide: true }, { label: "Page" }, { label: "When" }]}
            rows={u.feedback.map((f) => ({ key: f.id, cells: [f.text, f.page, `${when(f.createdAt)}${f.done ? " · done" : ""}`] }))}
            empty="None."
          />
        </Card>
      )}
    </>
  );
}

function RunRows({ runs, empty, showGame = true }: { runs: AdminRun[]; empty: string; showGame?: boolean }) {
  return (
    <DataRows
      label="Runs"
      columns={[{ label: "Answer", wide: true }, ...(showGame ? [{ label: "Game" }] : []), { label: "Status" }, { label: "AI" }, { label: "Cost", num: true }, { label: "When" }]}
      rows={runs.map((r) => ({
        key: r.id,
        href: `/admin/games/${encodeURIComponent(r.projectId)}`,
        cells: [r.text || "(no text)", ...(showGame ? [r.game] : []), `${r.status ?? "–"}${r.versionN ? ` v${r.versionN}` : ""}${r.attempt > 1 ? ` · attempt ${r.attempt}` : ""}`, r.model ?? "–", dollars(r.costUsd), when(r.createdAt)],
      }))}
      empty={empty}
    />
  );
}

// ---- 3. Games ----
const STATES = [
  { value: "", label: "All" },
  { value: "private", label: "Private" },
  { value: "shared", label: "Shared" },
  { value: "listed", label: "In the gallery" },
  { value: "hidden", label: "Hidden" },
];

export function GamesView() {
  const params = useSearchParams();
  const owner = params.get("owner") ?? "";
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [genre, setGenre] = useState("");
  const settled = useSettled(q);
  const { data, error, busy } = useLoad(() => api.admin.games({ q: settled, state, genre, owner }), JSON.stringify([settled, state, genre, owner]));
  return (
    <Card title="Games" titleId="games-title" level={1}>
      <div className="admin__bar">
        <SearchField id="games-q" label="Search by name, id or owner's email" placeholder="Name, id or owner's email" className="admin__grow" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ("")} />
        <div>
          <Select id="games-state" label="Which games" value={state} onChange={(e) => setState(e.target.value)}>
            {STATES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Select id="games-genre" label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)}>
            <option value="">Any genre</option>
            {GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {owner && (
        <p className="admin__muted">
          One owner&apos;s games. <TextLink href="/admin/games">Show everyone&apos;s</TextLink>
        </p>
      )}
      <Loading error={error} busy={busy}>
        {data && <GameRows games={data} empty={settled || state || genre ? "No game matches these filters." : "No games yet."} />}
      </Loading>
    </Card>
  );
}

function GameRows({ games, empty }: { games: AdminGameRow[]; empty: string }) {
  return (
    <DataRows
      label="Games"
      columns={[{ label: "Game", wide: true }, { label: "Owner" }, { label: "State" }, { label: "Genre" }, { label: "Versions", num: true }, { label: "Plays", num: true }, { label: "Failed", num: true }, { label: "Last built" }]}
      rows={games.map((g) => ({
        key: g.id,
        href: `/admin/games/${encodeURIComponent(g.id)}`,
        cells: [
          <>
            <Icon path={g.icon} />
            {g.name}
          </>,
          g.owner,
          g.state,
          g.genre ?? "–",
          num(g.versions),
          num(g.plays),
          num(g.failed),
          when(g.lastBuilt),
        ],
      }))}
      empty={empty}
    />
  );
}

export function GameView() {
  const { id } = useParams<{ id: string }>();
  const { data: g, error, busy } = useLoad(() => api.admin.game(id), id);
  return (
    <Loading error={error} busy={busy}>
      {g && <Game g={g} />}
    </Loading>
  );
}

function Game({ g }: { g: AdminGame }) {
  const playing = g.versionsList[0];
  return (
    <>
      <Card
        title={
          <>
            <Icon path={g.icon} />
            {g.name}
          </>
        }
        titleId="game-title" level={1}
      >
        <p className="admin__muted">
          {g.state} · {g.genre ?? "no genre"} · by <TextLink href={`/admin/users/${encodeURIComponent(g.ownerId)}`}>{g.ownerEmail}</TextLink> · made {when(g.createdAt)}
          {g.hiddenReason && ` · hidden: ${g.hiddenReason}`}
          {g.galleryAskAt && ` · owner asked ${when(g.galleryAskAt)}`}
          {g.galleryNoAt && ` · owner said no ${when(g.galleryNoAt)}`}
        </p>
        {g.pitch && <p>{g.pitch}</p>}
        <div className="admin__bar">
          {playing && (
            <ButtonLink href={playUrl(playing.buildId)} target="_blank" rel="noopener">
              Play v{playing.n}
            </ButtonLink>
          )}
          {g.state !== "private" && (
            <ButtonLink href={`/play/${g.id}`} look="quiet" target="_blank" rel="noopener">
              Share page
            </ButtonLink>
          )}
        </div>
        <StatTiles label="The game">
          <StatTile label="Versions" value={num(g.versions)} sub={`last built ${when(g.lastBuilt)}`} />
          <StatTile label="Plays" value={num(g.plays)} />
          <StatTile label="Failed builds" value={num(g.failed)} tone={g.failed ? "warn" : undefined} />
          <StatTile label="Reports" value={num(g.reports.filter((r) => !r.handled).length)} sub={`${g.reports.length} in all`} />
        </StatTiles>
      </Card>
      <Card title="Versions" titleId="game-versions">
        <DataRows
          label="Versions"
          columns={[{ label: "Version" }, { label: "What made it", wide: true }, { label: "When" }]}
          rows={g.versionsList.map((v) => ({
            key: String(v.n),
            cells: [<TextLink key="p" href={playUrl(v.buildId)} target="_blank" rel="noopener">{`Play v${v.n}`}</TextLink>, v.label, when(v.createdAt)],
          }))}
          empty="No version built yet."
        />
      </Card>
      <Card title="Runs" titleId="game-runs">
        <RunRows runs={g.runs} empty="No runs." showGame={false} />
      </Card>
      <Card title="Chat" titleId="game-chat">
        {g.chat.length ? (
          <div className="admin__chat">
            {g.chat.map((m) => (
              <div key={m.id} className={m.role === "agent" ? "admin__msg admin__msg--agent" : "admin__msg"}>
                <small>
                  {m.role === "agent" ? `AI ${m.model ?? ""} · ${m.status ?? ""}${m.versionN ? ` · v${m.versionN}` : ""} · ${num(m.credits)} credits · ${dollars(m.costUsd)}` : "Player"} · {when(m.createdAt)}
                </small>
                {m.text}
              </div>
            ))}
          </div>
        ) : (
          <p className="admin__muted">No messages.</p>
        )}
      </Card>
      {(g.android.length > 0 || g.reports.length > 0) && (
        <Card title="Android builds and reports" titleId="game-more">
          <DataRows
            label="Android builds"
            columns={[{ label: "Android build", wide: true }, { label: "Status" }, { label: "When" }]}
            rows={g.android.map((b) => ({ key: b.id, cells: [b.failMessage ?? b.id, `${b.status}${b.failCode ? ` (${b.failCode})` : ""}`, when(b.queuedAt)] }))}
            empty="No Android builds."
          />
          <DataRows
            label="Reports"
            columns={[{ label: "Report", wide: true }, { label: "Reason" }, { label: "When" }]}
            rows={g.reports.map((r) => ({ key: r.id, cells: [r.text ?? "(no words)", r.reason, `${when(r.createdAt)}${r.handled ? " · handled" : ""}`] }))}
            empty="No reports."
          />
        </Card>
      )}
    </>
  );
}

// ---- 4. Gallery ----
export function GalleryView() {
  const { data, error, busy, set } = useLoad(() => api.admin.gallery(), "");
  const [doing, setDoing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (g: AdminGalleryGame, action: AdminGalleryAction) => {
    setDoing(`${g.id}:${action}`);
    setProblem(null);
    try {
      set(await api.admin.galleryAct(g.id, action));
    } catch (e) {
      setProblem(`${g.name}: ${(e as Error).message}`);
    } finally {
      setDoing(null);
    }
  };
  const button = (g: AdminGalleryGame, action: AdminGalleryAction, label: string, look: "quiet" | "ink" = "quiet") => (
    <Button key={action} size="small" look={look} busy={doing === `${g.id}:${action}`} disabled={doing !== null && doing !== `${g.id}:${action}`} onClick={() => void act(g, action)} aria-label={`${label}: ${g.name}`}>
      {label}
    </Button>
  );
  const rows = (games: AdminGalleryGame[], actions: (g: AdminGalleryGame, i: number) => ReactNode): DataRow[] =>
    games.map((g, i) => ({
      key: g.id,
      href: `/admin/games/${encodeURIComponent(g.id)}`,
      cells: [
        <>
          <Icon path={g.icon} />
          {g.name}
        </>,
        g.owner,
        g.genre ?? "–",
        num(g.plays7),
        g.pin ? `pinned ${i + 1}` : g.askAt ? `asked ${when(g.askAt)}` : g.noAt ? `said no ${when(g.noAt)}` : "–",
      ],
      actions: actions(g, i),
    }));
  const columns = [{ label: "Game", wide: true }, { label: "Owner" }, { label: "Genre" }, { label: "Plays 7 days", num: true }, { label: "Place" }];
  return (
    <Loading error={error} busy={busy}>
      {problem && <ErrorLine>{problem}</ErrorLine>}
      {data && (
        <>
          <Card title={`In the gallery (${data.listed.length})`} titleId="gal-listed" level={1}>
            <p className="admin__muted">As /explore shows them by default: pinned games first in this order, then by plays this week.</p>
            <DataRows
              label="In the gallery"
              columns={columns}
              rows={rows(data.listed, (g, i) => [
                g.pin ? [i > 0 && data.listed[i - 1].pin ? button(g, "up", "Up") : null, data.listed[i + 1]?.pin ? button(g, "down", "Down") : null, button(g, "unpin", "Unpin")] : button(g, "pin", "Pin to top"),
                button(g, "hide", "Hide"),
                g.ours ? button(g, "unlist", "Take out") : null,
              ])}
              empty="The gallery is empty."
            />
          </Card>
          <Card title={`Hidden (${data.hidden.length})`} titleId="gal-hidden">
            <DataRows label="Hidden" columns={columns} rows={rows(data.hidden, (g) => button(g, "unhide", "Unhide"))} empty="Nothing hidden." />
          </Card>
          <Card title={`Ours, not in the gallery (${data.ours.length})`} titleId="gal-ours">
            <p className="admin__muted">TypePlay&apos;s showcase games and the admins&apos; own: listing one also shares it.</p>
            <DataRows label="Ours" columns={columns} rows={rows(data.ours, (g) => button(g, "list", "Put in the gallery", "ink"))} empty="All of ours are in the gallery." />
          </Card>
          <Card title={`Players' shared games (${data.askable.length})`} titleId="gal-ask">
            <p className="admin__muted">Their owners haven&apos;t put them in the gallery, so we only ask: the owner gets a notice (and a push, if on) with Allow.</p>
            <DataRows
              label="Players' shared games"
              columns={columns}
              rows={rows(data.askable, (g) => (g.askAt || g.noAt ? null : button(g, "ask", "Ask the owner")))}
              empty="No shared player games outside the gallery."
            />
          </Card>
        </>
      )}
    </Loading>
  );
}

// ---- 5. Issues ----
export function IssuesView() {
  const { data: d, error, busy } = useLoad(() => api.admin.issues(), "");
  return (
    <Loading error={error} busy={busy}>
      {d && <Issues d={d} />}
    </Loading>
  );
}

function Issues({ d }: { d: AdminIssues }) {
  const [open, setOpen] = useState<string | null>(null);
  const group = d.failedBuilds.find((g) => g.reason === open);
  return (
    <>
      <Card title="Failed builds, 30 days, by reason" titleId="is-failed" level={1}>
        <DataRows
          label="Failed builds by reason"
          columns={[{ label: "Reason", wide: true }, { label: "Runs", num: true }, { label: "Last" }]}
          rows={d.failedBuilds.map((g) => ({
            key: g.reason,
            cells: [g.reason, num(g.count), when(g.runs[0]?.createdAt ?? null)],
            actions: (
              <Button size="small" look={open === g.reason ? "ink" : "quiet"} onClick={() => setOpen(open === g.reason ? null : g.reason)} aria-expanded={open === g.reason}>
                {open === g.reason ? "Close" : "Runs"}
              </Button>
            ),
          }))}
          empty="No failed builds in 30 days."
        />
        {group && <RunRows runs={group.runs} empty="None." />}
      </Card>
      <Card title="Runs our server stopped and ran again" titleId="is-retried">
        <RunRows runs={d.retried} empty="No retried runs in 30 days." />
      </Card>
      <Card title="Gallery reports" titleId="is-reports">
        <DataRows
          label="Gallery reports"
          columns={[{ label: "Game", wide: true }, { label: "Reason" }, { label: "Words" }, { label: "When" }]}
          rows={d.reports.map((r) => ({ key: r.id, href: `/admin/games/${encodeURIComponent(r.projectId)}`, cells: [r.game, r.reason, r.text ?? "–", `${when(r.createdAt)}${r.handled ? " · handled" : " · open"}`] }))}
          empty="No reports."
        />
      </Card>
      <Card title="Feedback and bug notes" titleId="is-feedback">
        <DataRows
          label="Feedback"
          columns={[{ label: "What they said", wide: true }, { label: "Who" }, { label: "Page" }, { label: "When" }]}
          rows={d.feedback.map((f) => ({ key: f.id, href: f.projectId ? `/admin/games/${encodeURIComponent(f.projectId)}` : `/admin/users/${encodeURIComponent(f.userId)}`, cells: [f.text, f.email, f.page, `${when(f.createdAt)}${f.done ? " · done" : ""}`] }))}
          empty="No feedback."
        />
      </Card>
      <Card title="Refunds and chargebacks" titleId="is-money">
        <DataRows
          label="Refunds and chargebacks"
          columns={[{ label: "Who", wide: true }, { label: "What" }, { label: "Amount", num: true }, { label: "When" }]}
          rows={[
            ...d.refunds.map((r) => ({ key: r.id, href: `/admin/users/${encodeURIComponent(r.userId)}`, cells: [r.email, `refund ${r.status}${r.reason ? `: ${r.reason}` : ""}`, money(r.cents), when(r.createdAt)] })),
            ...d.chargebacks.map((c) => ({ key: c.id, href: c.userId ? `/admin/users/${encodeURIComponent(c.userId)}` : undefined, cells: [c.email ?? "a closed account", "chargeback", money(c.cents), when(c.paidAt)] })),
          ]}
          empty="No refunds or chargebacks."
        />
      </Card>
      <Card title="Android build failures" titleId="is-android">
        <DataRows
          label="Android build failures"
          columns={[{ label: "Game", wide: true }, { label: "Code" }, { label: "Message" }, { label: "When" }]}
          rows={d.android.map((b) => ({ key: b.id, href: `/admin/games/${encodeURIComponent(b.projectId)}`, cells: [b.game, b.failCode ?? "–", b.failMessage ?? "–", when(b.queuedAt)] }))}
          empty="No failed Android builds."
        />
      </Card>
    </>
  );
}

// ---- 6. Marketing ----
export function MarketingView() {
  const { data: m, error, busy } = useLoad(() => api.admin.marketing(), "");
  return (
    <Loading error={error} busy={busy}>
      {m && <Marketing m={m} />}
    </Loading>
  );
}

function Marketing({ m }: { m: AdminMarketing }) {
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  return (
    <>
      <Card title="Sign-ups by source, 90 days" titleId="mk-sources" level={1}>
        <p className="admin__muted">
          A source is the first visit&apos;s utm_source or ref (typeplay.app/?ref=tiktok), else the site that linked to us; direct: none. It is kept on the account at sign-in.
        </p>
        <DataRows
          label="Sources"
          columns={[{ label: "Source", wide: true }, { label: "Sign-ups", num: true }, { label: "First build", num: true }, { label: "Paid", num: true }, { label: "Income", num: true }]}
          rows={m.sources.map((s) => ({ key: s.source, cells: [s.source, num(s.signUps), `${num(s.firstBuild)} (${pct(s.firstBuild, s.signUps)})`, `${num(s.payers)} (${pct(s.payers, s.signUps)})`, money(s.paidCents)] }))}
          empty="No sign-ups in 90 days."
        />
      </Card>
      <Card title="Genres" titleId="mk-genres">
        <DataRows label="Genres" columns={[{ label: "Genre", wide: true }, { label: "Games", num: true }]} rows={m.genres.map((g) => ({ key: g.genre, cells: [g.genre, num(g.games)] }))} empty="No games with a genre yet." />
      </Card>
      <Card title="Top first prompts, 90 days" titleId="mk-prompts">
        <p className="admin__muted">Each game&apos;s first message, lower case; who wrote it is not shown.</p>
        <DataRows label="Top first prompts" columns={[{ label: "Prompt", wide: true }, { label: "Games", num: true }]} rows={m.prompts.map((p) => ({ key: p.text, cells: [p.text, num(p.count)] }))} empty="No prompts yet." />
      </Card>
      <Card title="Words in first prompts" titleId="mk-words">
        <DataRows label="Top words" columns={[{ label: "Word", wide: true }, { label: "Prompts", num: true }]} rows={m.words.map((w) => ({ key: w.word, cells: [w.word, num(w.count)] }))} empty="No prompts yet." />
      </Card>
    </>
  );
}
