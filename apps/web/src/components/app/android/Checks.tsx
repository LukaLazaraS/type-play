import type { AndroidCheck } from "@typeplay/shared";
import { withAddresses } from "@/components/ui/Address";
import { CheckLines } from "@/components/ui/CheckLines";

/** The checks list of a finished build: a tick, or the hot dot and one sentence on what is wrong. */
export function Checks({ checks }: { checks: AndroidCheck[] }) {
  return <CheckLines lines={checks.map((c) => ({ id: c.id, status: c.ok ? "ok" : "fail", text: withAddresses(c.text) }))} />;
}
