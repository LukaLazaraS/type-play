"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "./cx";

/**
 * An app icon as a settings tile (DESIGN.md "App icon": the icon radius, Ink Recess under the picture, a hairline inside
 * the edge so a light icon keeps its shape on paper): the Share menu's Icon part, the Android page's identity card and
 * form. `src`: the picture; without one, or when it fails to load, `children` show instead (the neutral icon). `label`:
 * the picture is announced by it; without one the tile is decoration (its words are beside it).
 */
export function IconTile({ src, size = 64, label, className, children }: { src?: string | null; size?: number; label?: string; className?: string; children?: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  const shown = src && broken !== src ? src : null;
  return (
    <span
      className={cx("icontile", className)}
      style={{ "--tile": `${size}px` } as CSSProperties}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 1024 PNG on the games origin, or a picture in memory
        <img key={shown} src={shown} alt="" onError={() => setBroken(shown)} />
      ) : (
        children
      )}
    </span>
  );
}
