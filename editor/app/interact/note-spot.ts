import type { ScreenBox, Side } from '../tip-card.ts';

// A card can touch the edge of its reserved space. The facing edge needs
// extra space for the notch; the other edges just leave a little breathing room.
const rim = 3, notch = 9;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function noteSpot(target: ScreenBox, { w, h }: { w: number; h: number },
  frame: ScreenBox, avoid: readonly ScreenBox[], sides: readonly Side[]) {
  let best: { box: ScreenBox; side: Side; distance: number } | undefined;
  for (const side of sides) {
    const left = side === 'right' ? notch : rim, right = side === 'left' ? notch : rim;
    const top = side === 'below' ? notch : rim, bottom = side === 'above' ? notch : rim;
    const minX = Math.max(frame.left + left, side === 'right' ? target.right + left : -Infinity);
    const maxX = Math.min(frame.right - w - right, side === 'left' ? target.left - w - right : Infinity);
    const minY = Math.max(frame.top + top, side === 'below' ? target.bottom + top : -Infinity);
    const maxY = Math.min(frame.bottom - h - bottom, side === 'above' ? target.top - h - bottom : Infinity);
    if (minX > maxX || minY > maxY) continue;
    const x = side === 'left' ? target.left - w - right : side === 'right' ? target.right + left : (target.left + target.right - w) / 2;
    const y = side === 'above' ? target.top - h - bottom : side === 'below' ? target.bottom + top : (target.top + target.bottom - h) / 2;

    // Express each obstacle as the open rectangle of forbidden card origins.
    // The nearest free origin either keeps the ideal x or runs along a
    // rectangle edge. At each x, scan the forbidden y intervals in order.
    const blocked = avoid.map(b => ({ left: b.left - w - right, right: b.right + left, top: b.top - h - bottom, bottom: b.bottom + top }))
      .filter(b => b.left < maxX && b.right > minX && b.top < maxY && b.bottom > minY)
      .sort((a, b) => a.top - b.top);
    const xs = new Set([clamp(x, minX, maxX)]);
    for (const b of blocked) {
      if (b.left >= minX && b.left <= maxX) xs.add(b.left);
      if (b.right >= minX && b.right <= maxX) xs.add(b.right);
    }
    for (const px of xs) {
      const dx = (px - x) ** 2;
      if (best && dx >= best.distance) continue;
      const column = blocked.filter(b => px > b.left && px < b.right);
      let below = clamp(y, minY, maxY), above = below;
      for (const b of column) if (below > b.top && below < b.bottom) below = b.bottom;
      for (const b of column.reverse()) if (above > b.top && above < b.bottom) above = b.top;
      for (const py of [below, above]) {
        if (py < minY || py > maxY) continue;
        const distance = dx + (py - y) ** 2;
        if (!best || distance < best.distance) best = { box: { left: px, right: px + w, top: py, bottom: py + h }, side, distance };
      }
    }
    if (best?.distance === 0) break;
  }
  return best;
}
