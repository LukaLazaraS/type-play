// The game page's answer (src/projects/views.ts `full`) when a build ends while it is being read: its status comes from this
// process and the rest from the database, so it is read again instead of saying "idle" beside a message still "running"
// (2026-12-26). Pure: a stand-in database and queue.
//   npm run test:views -w @typeplay/server        (after npm run build)
const { ProjectViews } = await import("../dist/projects/views.js");

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const at = new Date("2026-12-26T10:00:00Z");
const person = { id: "u1", name: "Maker", email: "maker@dev.test", avatarUrl: null };
const project = (over) => ({ id: "p1", ownerId: "u1", name: "Spike Cat", tags: [], hiddenAt: null, createdAt: at, updatedAt: at, owner: { ...person, plan: "free" }, members: [], versions: [], currentVersion: null, ...over });
const message = (over) => ({ id: "m1", role: "agent", text: "", createdAt: at, startedAt: at, finishedAt: null, model: "fast", plan: "free", credits: null, versionN: null, suggestions: [], attachments: [], ...over });
const building = project({ messages: [message({ status: "running" })] });
const built = project({ messages: [message({ status: "done", credits: 5, versionN: 1, finishedAt: at })], versions: [{ n: 1, label: "First", buildId: "p1-v1", createdAt: at }], currentVersion: 1 });

/** The page's answer when the n-th read of the game sees `rows[n]` and the build's status after it is `statuses[n]`. */
async function read(first, rows, statuses) {
  let status = first;
  let reads = 0;
  const prisma = {
    project: {
      findUniqueOrThrow: async () => {
        const row = rows[Math.min(reads, rows.length - 1)];
        status = statuses[Math.min(reads, statuses.length - 1)];
        reads++;
        return row;
      },
    },
  };
  const views = new ProjectViews(prisma, { status: () => status, placeOf: () => null }, { totals: async () => new Map() });
  return { view: await views.full("p1", "u1"), reads: () => reads };
}

console.log("a build that ends while the page is read");
const raced = await read("running", [building, built], ["idle"]);
ok(raced.view.status === "idle" && raced.view.currentVersion === 1 && raced.view.messages[0].status === "done" && raced.view.messages[0].credits === 5, "idle, with its version, its message done and its credits");
ok(raced.reads() === 2, "read twice");
const quiet = await read("running", [building], ["running"]);
ok(quiet.view.status === "running" && quiet.view.messages[0].status === "running" && quiet.reads() === 1, "one that goes on: read once");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
