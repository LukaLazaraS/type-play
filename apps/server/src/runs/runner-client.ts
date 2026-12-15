// Talks to the runner (apps/server/runner/runner.mjs) over its Unix socket. On the live server
// everything that executes inside a game folder goes there: game agent runs, Godot exports, git and the Tune panel's
// save (tools/tuning.mjs).
// The runner runs it as a throwaway user in a container that has no secrets and no internet.
// Protocol: POST /jobs with {kind, project, args, env}; the answer streams NDJSON lines:
// {"o": stdout line} {"e": stderr text} … then {"x": exit code, "s": signal} (or {"err": text}).
// Closing the request stops the job.
import { request, type ClientRequest } from "node:http";
import { config } from "../env.js";
import { readLines } from "./lines.js";

export type RunnerKind = "agent" | "export" | "android" | "git" | "remove" | "tune" | "store" | "ios" | "windows";

export interface RunnerJob {
  kind: RunnerKind;
  /** The project id: the runner works only in <DATA_DIR>/projects/<project>. */
  project: string;
  args?: string[];
  /** Only the agent's ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY (a run token) and AGENT_AUTH pass. */
  env?: Record<string, string>;
  /** Android and store jobs: the launcher icon's picture (store: the 512 store icon), base64, at most 1 MB (written into the job's home). */
  files?: Record<string, string>;
  /** Agent jobs: the pictures the player's message carries, by attachment id and format, in their order. The runner
   * copies them from <DATA_DIR>/attachments into the job's home and passes run.mjs --images (2026-11-04). */
  images?: { id: string; format: string }[];
}

export interface JobExit {
  /** The process's exit code; null when it was killed or the runner failed. */
  code: number | null;
  error?: string;
  /**
   * Our server ended the job, not the job itself (2026-12-04, runs.service `retry`): `oom`, the runner saw the container's
   * OOM kill count rise while the job's process died by a SIGKILL it didn't send; `killed`, such a SIGKILL without the
   * count (nothing else can send one: job users can't signal each other); `runner`, the runner crashed or was down.
   */
  infra?: "oom" | "killed" | "runner";
}

export interface RunnerProcess {
  exit: Promise<JobExit>;
  kill(): void;
}

export function startRunnerJob(job: RunnerJob, onLine: (line: string) => void, onStderr?: (text: string) => void): RunnerProcess {
  let req: ClientRequest | null = null;
  let cancelled = false;
  const exit = new Promise<JobExit>((resolve) => {
    let settled = false;
    const done = (r: JobExit) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const body = JSON.stringify(job);
    req = request(
      {
        socketPath: config.runnerSocket,
        path: "/jobs",
        method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
      },
      (res) => {
        if (res.statusCode !== 200) {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => done({ code: null, error: `runner ${res.statusCode}: ${text.slice(0, 300)}` }));
          return;
        }
        // A cancel destroys the request: the stream then errors, which must not crash the API.
        res.on("error", () => done({ code: null, error: "stopped" }));
        // Bounded (lines.ts): the runner already cuts a job's lines, but never trust one hop to do it.
        readLines(res, (line) => {
          if (!line) return;
          let m: { o?: unknown; e?: unknown; x?: number | null; s?: string | null; k?: unknown; err?: unknown };
          try {
            m = JSON.parse(line);
          } catch {
            return;
          }
          if (typeof m.o === "string") onLine(m.o);
          else if (typeof m.e === "string") onStderr?.(m.e);
          else if ("x" in m)
            done({
              code: m.x ?? null,
              error: m.x === 0 ? undefined : m.s ? `stopped (${m.s})` : `exit code ${m.x}`,
              ...(m.k === "oom" || m.k === "killed" ? { infra: m.k, error: m.k === "oom" ? "killed for memory (the kernel's OOM killer)" : `killed (${m.s ?? "SIGKILL"}) by something other than us` } : {}),
            });
          else if (typeof m.err === "string") done({ code: null, error: m.err });
        });
        // No exit line: the runner went away mid-job (crashed, restarted). A cancel settled "stopped" first.
        res.on("close", () => done({ code: null, error: "the runner closed the connection", infra: "runner" }));
      },
    );
    req.on("error", (e) => done({ code: null, error: `runner unreachable: ${e.message}`, ...(cancelled ? {} : { infra: "runner" as const }) }));
    req.end(body);
  });
  return {
    exit,
    kill: () => {
      cancelled = true;
      req?.destroy();
    },
  };
}

/** Runs a short job and collects its output. */
export async function runnerExec(job: RunnerJob): Promise<JobExit & { stdout: string; stderr: string }> {
  const out: string[] = [];
  let stderr = "";
  const r = await startRunnerJob(job, (l) => out.push(l), (t) => (stderr += t)).exit;
  return { ...r, stdout: out.join("\n"), stderr };
}

/** Whether the runner answers (the API's /health). */
export function runnerHealthy(timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const req = request({ socketPath: config.runnerSocket, path: "/health", method: "GET", timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}
