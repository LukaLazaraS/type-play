/* eslint-disable @next/next/no-img-element -- object URLs of pictures fetched with the sign-in header, not files Next can optimise */
import type { ReactNode } from "react";
import { cx } from "./cx";

/**
 * A picture shown at its own shape (the Play wizard's icon, feature graphic and screenshots, 2026-11-22): Field behind
 * it at the field radius, the hairline of ink at 10% inside its edge (a white picture on the white card still reads as
 * one), `width` / `height` keeping its room before it arrives, so nothing jumps. Without `src` the room stays Field,
 * with `waiting` words (or nothing) in it; the picture fades in over 160ms (opacity alone, so reduced motion keeps it).
 */
export function Picture({ src, alt, width, height, waiting, round, className }: { src: string | null; alt: string; width: number; height: number; waiting?: ReactNode; round?: "icon"; className?: string }) {
  return (
    <span className={cx("picture", round === "icon" && "picture--icon", className)} style={{ aspectRatio: `${width} / ${height}` }}>
      {src ? <img src={src} alt={alt} width={width} height={height} decoding="async" /> : waiting ? <span className="picture__waiting">{waiting}</span> : null}
    </span>
  );
}
