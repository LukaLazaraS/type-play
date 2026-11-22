"use client";

import { Picture } from "./Picture";

/**
 * One picture to pick or leave out, in an order (the Play wizard's screenshots, 2026-11-22): a button holding the
 * picture whole (Picture), pressed while picked (`aria-pressed`), with its place in the order in an ink circle at its top
 * corner, or an empty paper ring while left out. Picked pictures are whole, left-out ones muted to 45%, so the pick reads
 * without the number. Presses scale to 0.97; the two-tone ring for the keyboard; 44px and more for a finger.
 */
export function PickTile({ src, label, width, height, order, disabled, onToggle }: { src: string | null; label: string; width: number; height: number; order: number | null; disabled?: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="picktile" aria-pressed={order !== null} aria-label={label} disabled={disabled} data-picked={order !== null || undefined} onClick={onToggle}>
      <Picture src={src} alt="" width={width} height={height} className="picktile__picture" />
      <span className="picktile__order" aria-hidden="true">
        {order !== null && <span className="figures">{order}</span>}
      </span>
    </button>
  );
}
