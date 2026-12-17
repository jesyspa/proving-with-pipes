import type { ScreenBox, Side } from '../tip-card.ts';

// The rotated 10px diamond extends 8px past the card; its center stays
// at least 12px from the card's corners.
export const NOTCH = 8;
const notch = NOTCH, corner = 12;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function noteSpot(target: ScreenBox, { w, h }: { w: number; h: number },
  frame: ScreenBox, avoid: readonly ScreenBox[], sides: readonly Side[]) {
  let best: { box: ScreenBox; side: Side; at: number; distance: number } | undefined;
  for (const side of sides) {
    const across = side === 'above' || side === 'below';
    const before = side === 'above' || side === 'left';
    const edge = side === 'above' ? target.top : side === 'below' ? target.bottom : side === 'left' ? target.left : target.right;
    const size = across ? h : w, span = across ? w : h;
    const near = edge + (before ? -size - notch : notch), far = near + size;
    if (near < (across ? frame.top : frame.left) || far > (across ? frame.bottom : frame.right)) continue;

    const start = across ? target.left : target.top, end = across ? target.right : target.bottom;
    const lo = Math.max(start - span + corner, across ? frame.left : frame.top);
    const hi = Math.min(end - corner, (across ? frame.right : frame.bottom) - span);
    if (lo > hi) continue;
    const ideal = (start + end - span) / 2;

    // Slide along the tag, not away from it. Only obstacles crossing this
    // row/column can block the card. The closest free origin is its ideal
    // point or the edge of one of their forbidden intervals.
    const blocked = avoid.flatMap(b => {
      const a = across ? b.top : b.left, z = across ? b.bottom : b.right;
      if (near >= z || far <= a) return [];
      return [{ lo: (across ? b.left : b.top) - span, hi: across ? b.right : b.bottom }];
    });
    const candidates = [clamp(ideal, lo, hi), ...blocked.flatMap(b => [b.lo, b.hi])];
    for (const p of candidates) {
      if (p < lo || p > hi || blocked.some(b => p > b.lo && p < b.hi)) continue;
      const at = clamp((start + end) / 2, p + corner, p + span - corner);
      // The tip itself must also have a clear path to the tag.
      if (avoid.some(b => across
        ? b.left < at + 2 && b.right > at - 2 && b.bottom > Math.min(edge, far) && b.top < Math.max(edge, near)
        : b.top < at + 2 && b.bottom > at - 2 && b.right > Math.min(edge, far) && b.left < Math.max(edge, near))) continue;
      const distance = Math.abs(p - ideal);
      if (!best || distance < best.distance) {
        const box = across ? { left: p, top: near, right: p + span, bottom: far }
          : { left: near, top: p, right: far, bottom: p + span };
        best = { box, side, at: at - p, distance };
      }
    }
    if (best?.distance === 0) break;
  }
  return best;
}
