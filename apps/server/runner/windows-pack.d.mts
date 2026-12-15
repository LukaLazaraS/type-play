// Types for windows-pack.mjs, so the API's stub (src/steam/job.ts) writes the same zip and README as the job.
export const EXE_NAME_RE: RegExp;
export function readme(appName: string, exeName: string): string;
export function zipOf(entries: { name: string; data: Buffer }[], now?: Date): Buffer;
