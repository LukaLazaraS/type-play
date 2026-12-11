"use client";

import { useEffect } from "react";
import { noteSource } from "@/lib/source";

/** Notes where the visitor came from on the first page they open (lib/source.ts). Renders nothing. */
export function SourceNote() {
  useEffect(() => noteSource(), []);
  return null;
}
