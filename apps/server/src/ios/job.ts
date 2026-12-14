// The Xcode project export of one iOS build (docs/ios-export-design.md §4-5): Godot headless with the server's preset,
// in the runner (live) or as child processes in a scratch folder (this PC), then the check (inspect.ts) and the zip.
// The real body lands with the runner job `ios`; until then a real (non-fake) build fails `toolchain`.
import type { IosCheckItem } from "@typeplay/shared";

export interface IosExportJob {
  projectId: string;
  buildId: string;
  /** The game folder. */
  dir: string;
  commit: string;
  bundleId: string;
  version: string;
  buildNumber: number;
  appName: string;
  teamId: string;
  orientation: "portrait" | "landscape";
  /** The 1024 icon (RGB PNG, no alpha), or null for the placeholder. */
  icon: Buffer | null;
  logFile: string;
}

export interface IosExportResult {
  /** The zip on this machine's disk (the api uploads it, then deletes it). */
  zipPath: string;
  bytes: number;
  sha256: string;
  checks: IosCheckItem[];
}

export class IosExportError extends Error {
  constructor(
    readonly code: "toolchain" | "game" | "check" | "timeout",
    message: string,
  ) {
    super(message);
  }
}

export interface IosExportHandle {
  done: Promise<IosExportResult>;
  kill(): void;
}

export function startIosExport(_j: IosExportJob): IosExportHandle {
  return { done: Promise.reject(new IosExportError("toolchain", "the iOS exporter isn't installed on this server yet")), kill: () => {} };
}
