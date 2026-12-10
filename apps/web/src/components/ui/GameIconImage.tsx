"use client";

import { getImageProps } from "next/image";
import { useState } from "react";

/**
 * The icon's picture through the image optimizer (2026-12-10): the games origin's 1024 PNG at quality 88 (next.config
 * `qualities`, `remotePatterns`), widths from the slot's size up to 4x it (at most 512), so a 36 px card icon gets 48-128
 * px instead of the 1024 PNG, which the browser shrank to jagged edges at 1x. Lazy and low priority: never before the
 * page's own first paint.
 */
function optimized(src: string, size: number) {
  const { props } = getImageProps({ src, alt: "", width: 1024, height: 1024, quality: 88, sizes: `${size}px`, fetchPriority: "low" });
  const candidates = (props.srcSet ?? "").split(", ").filter((c) => {
    const w = parseInt(c.slice(c.lastIndexOf(" ") + 1), 10);
    return w >= size && w <= Math.min(512, size * 4);
  });
  return { ...props, src: candidates.at(-1)?.split(" ")[0] ?? props.src, srcSet: candidates.join(", ") };
}

/**
 * A game's own app icon (2026-12-04: made at build time from the game's art, or the owner's upload), small beside its name:
 * the gallery card, the share page. Rounded like a phone's icon, a hairline so a light icon keeps its edge on paper. A
 * picture the optimizer can't give (a production build on this PC refuses the local games origin) falls back to the PNG
 * itself; one that fails to load at all takes no room (the name stands alone, as for a game without an icon).
 */
export function GameIconImage({ src, size = 36, className }: { src: string; size?: number; className?: string }) {
  const [state, setState] = useState<"optimized" | "plain" | "broken">("optimized");
  if (state === "broken") return null;
  const fail = () => setState((s) => (s === "optimized" ? "plain" : "broken"));
  const picture = state === "optimized" ? optimized(src, size) : { src };
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image's props, srcset kept to the slot's widths
    <img
      key={state}
      {...picture}
      className={`gameicon${className ? ` ${className}` : ""}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={fail}
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) fail();
      }}
    />
  );
}
