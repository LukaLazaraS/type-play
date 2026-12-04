"use client";

import { useState } from "react";

/**
 * A game's own app icon (2026-12-04: made at build time from the game's art, or the owner's upload), small beside its name:
 * the gallery card, the share page. Rounded like a phone's icon, a hairline so a light icon keeps its edge on paper. A
 * picture that fails to load takes no room (the name stands alone, as for a game without an icon).
 */
export function GameIconImage({ src, size = 36, className }: { src: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 1024 PNG on the games origin, shown small
    <img
      className={`gameicon${className ? ` ${className}` : ""}`}
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setBroken(true);
      }}
    />
  );
}
