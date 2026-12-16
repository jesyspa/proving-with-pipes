import type { Pt, Rect, Size } from '../board.ts';

export type LandingGesture = { kind: 'click' | 'auto'; at: Pt }
  | { kind: 'move'; at: Pt; grab: Pt }
  | { kind: 'draw'; box: Rect };
export type LandingRefusal = 'edge' | 'overlap' | 'no-room' | 'too-small' | 'invalid-size';
export type LandingAim = { box: Rect; refused?: LandingRefusal };
export type LandingShape = { size: Size; sizable: boolean; footprint: (size: Size) => readonly Rect[] };

const endX = (r: Rect) => r.x + r.w;
const endY = (r: Rect) => r.y + r.h;
const inside = (r: Rect, p: Pt) => p.x >= r.x && p.x <= endX(r) && p.y >= r.y && p.y <= endY(r);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
type Span = [number, number];
const cuts = (ns: number[]) => [...new Set(ns)].sort((a, b) => a - b);

function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of spans.sort(([a], [b]) => a - b)) {
    const last = out.at(-1);
    if (last && last[1] >= a) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// A sweep also serves the corner-space decomposition. Open obstacle edges
// need their own zero-width slices: even a box that fits exactly can land.
function slices(edges: number[], lines: boolean, spans: (x: number) => Span[]): Rect[] {
  const out: Rect[] = [], active = new Map<string, Rect>();
  const slice = (x: number, right: number) => {
    const on = (x + right) / 2;
    for (const [y, bottom] of spans(on)) {
      const key = `${y}:${bottom}`, last = active.get(key);
      if (last && endX(last) === x) last.w = right - last.x;
      else {
        const box = { x, y, w: right - x, h: bottom - y };
        active.set(key, box); out.push(box);
      }
    }
  };
  edges.forEach((x, i) => {
    if (lines) slice(x, x);
    if (i + 1 < edges.length) slice(x, edges[i + 1]);
  });
  return out;
}

export function mergeWash(boxes: readonly Rect[]): Rect[] {
  const rects = boxes.filter(b => b.w > 0 && b.h > 0);
  return slices(cuts(rects.flatMap(b => [b.x, endX(b)])), false, x =>
    merge(rects.filter(b => x > b.x && x < endX(b)).map(b => [b.y, endY(b)])));
}

// Each obstacle becomes the open set of corners whose footprint intersects it.
function cornerSpace(room: Rect, blocked: readonly Rect[], footprint: readonly Rect[]) {
  const x = room.x - Math.min(...footprint.map(b => b.x)), y = room.y - Math.min(...footprint.map(b => b.y));
  const right = endX(room) - Math.max(...footprint.map(endX)), bottom = endY(room) - Math.max(...footprint.map(endY));
  const bounds = { x, y, w: right - x, h: bottom - y };
  const walls = blocked.flatMap(b => footprint.map(s => ({ x: b.x - endX(s), y: b.y - endY(s), w: b.w + s.w, h: b.h + s.h })))
    .filter(b => endX(b) > x && b.x < right && endY(b) > y && b.y < bottom);
  const refusal = (p: Pt): LandingRefusal | undefined => !inside(bounds, p) ? 'edge'
    : walls.some(b => p.x > b.x && p.x < endX(b) && p.y > b.y && p.y < endY(b)) ? 'overlap' : undefined;
  let free: Rect[] | undefined;
  const cells = () => free ??= right < x || bottom < y ? [] : slices(
    cuts([x, right, ...walls.flatMap(b => [b.x, endX(b)].filter(q => q > x && q < right))]), true, at => {
      const spans = walls.filter(b => at > b.x && at < endX(b)).map(b => [b.y, endY(b)] as Span).sort(([a], [b]) => a - b);
      const open: Span[] = [];
      let low = y;
      for (const [a, b] of spans) {
        if (b <= low) continue;
        if (a >= low) open.push([low, Math.min(a, bottom)]);
        low = b;
        if (low > bottom) break;
      }
      if (low <= bottom) open.push([low, bottom]);
      return open;
    });
  return { refusal, cells };
}

function drawnRefusal(room: Rect, blocked: readonly Rect[], box: Rect, footprint: readonly Rect[]): LandingRefusal | undefined {
  for (const s of footprint) {
    const x = box.x + s.x, y = box.y + s.y, right = x + s.w, bottom = y + s.h;
    if (x < room.x || y < room.y || right > endX(room) || bottom > endY(room)) return 'edge';
    if (blocked.some(b => x < endX(b) && y < endY(b) && right > b.x && bottom > b.y)) return 'overlap';
  }
}

function nearest(cells: readonly Rect[], at: Pt, size: Size, cover: boolean): Pt | undefined {
  const center = { x: at.x - size.w / 2, y: at.y - size.h / 2 };
  let best: Pt | undefined, distance = Infinity;
  for (const box of cells) {
    // A zone clicked here must cover the click, not merely be near it.
    const left = cover ? Math.max(box.x, at.x - size.w) : box.x;
    const right = cover ? Math.min(endX(box), at.x) : endX(box);
    const top = cover ? Math.max(box.y, at.y - size.h) : box.y;
    const bottom = cover ? Math.min(endY(box), at.y) : endY(box);
    if (left > right || top > bottom) continue;
    const x = clamp(center.x, left, right), y = clamp(center.y, top, bottom);
    const d = (x - center.x) ** 2 + (y - center.y) ** 2;
    if (d < distance) { best = { x, y }; distance = d; }
  }
  return best;
}

// One feasible set is used for testing a corner, fitting a zone around a
// click, and painting the union of body boxes over those corners.
export function landingGeometry(room: Rect, blocked: readonly Rect[], shape: LandingShape) {
  const { size, sizable, footprint } = shape;
  const spots = cornerSpace(room, blocked, footprint(size));
  let wash: Rect[] | undefined;
  return {
    land(gesture: LandingGesture): LandingAim {
      if (gesture.kind === 'draw') {
        const { box } = gesture;
        const refused = !sizable || ![box.x, box.y, box.w, box.h].every(Number.isFinite) ? 'invalid-size'
          : box.w < size.w || box.h < size.h ? 'too-small'
          : drawnRefusal(room, blocked, box, footprint(box));
        return { box, refused };
      }
      const { at } = gesture;
      const grab = gesture.kind === 'move' ? gesture.grab : { x: size.w / 2, y: size.h / 2 };
      const box = { x: at.x - grab.x, y: at.y - grab.y, ...size };
      const refused = spots.refusal(box);
      if (!refused || (gesture.kind !== 'auto' && (!sizable || gesture.kind !== 'click'))) return { box, refused };
      const fit = nearest(spots.cells(), at, size, gesture.kind === 'click');
      // A zone clicked where none of its least size covers the click has no room there.
      return fit ? { box: { ...box, ...fit } } : { box, refused: gesture.kind === 'click' ? 'no-room' : refused };
    },
    wash: () => wash ??= mergeWash(spots.cells().map(b => ({ ...b, w: b.w + size.w, h: b.h + size.h }))),
  };
}
