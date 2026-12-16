// A beat's speech bubble: beside the board, with a pointer to each port it
// names. Pointers enter tags from above or below, keeping clear of blocks.
// No DOM here.
import type { Beat, Bubble } from '../../../campaign/schema.mjs';
import { textW } from '../canvas/geometry.ts';
import { esc, MONO, SANS } from '../canvas/render.ts';
import { runs } from '../interact/dialog.ts';
import { routeAround } from '../canvas/routing.ts';
import type { Obstacle } from '../canvas/routing.ts';
import type { Rect } from '../board.ts';
import type { Palette } from '../canvas/theme.ts';

// How far above and below the board's frame a pointer may run.
export const BUBBLE_LANE = 12;
const EDGE = 8, GAP = 20, SIZE = 15, LINE = 19, PAD = 12, COLUMNS = 14;

const n = (v: number) => +v.toFixed(1);

interface Run { text: string; code: boolean }
const bare = (line: readonly Run[]) => line.map((run) => run.text).join('');

function layout(text: string) {
  // A word keeps its runs, so that code may hold spaces or abut punctuation.
  const words: Run[][] = [[]];
  runs(text.trim()).forEach((run, i) => run.split(/\s+/).forEach((part, k) => {
    if (k) words.push([]);
    if (part) words.at(-1)!.push({ text: part, code: i % 2 === 1 });
  }));
  const lines: Run[][] = [];
  for (const word of words.filter((w) => w.length)) {
    const last = lines.at(-1);
    if (last && bare(last).length + 1 + bare(word).length <= COLUMNS) last.push({ text: ' ', code: false }, ...word);
    else lines.push([...word]);
  }
  return { lines, w: Math.max(...lines.map((line) => textW(bare(line), SIZE))) + 2 * PAD, h: lines.length * LINE + 2 * PAD };
}

// The width to keep free beside every board of a scene.
export const bubbleRoom = (beats: readonly Pick<Beat, 'bubble'>[]) =>
  Math.max(0, ...beats.map(({ bubble }) => bubble ? GAP + layout(bubble.text).w + EDGE : 0));

export interface Callout {
  frame: Rect;
  targets: { name: string; tag: Rect; below: boolean }[];
  obstacles?: Obstacle[];
}

export function bubblePointers({ targets, frame, obstacles = [] }: Callout, box: Rect, color: string, live = false) {
  const { x, y, w, h } = box, middle = x + w / 2;
  const edge = live ? frame.x + frame.w + 4 : middle;
  const bounds = { x: frame.x, y: frame.y - BUBBLE_LANE, w: edge - frame.x, h: frame.h + 2 * BUBBLE_LANE };
  return targets.map(({ name, tag, below }) => {
    const lane = below ? frame.y + frame.h + BUBBLE_LANE / 2 : frame.y - BUBBLE_LANE / 2;
    const at = tag.x + tag.w / 2, tip = below ? tag.y + tag.h + 2 : tag.y - 2, back = tip + (below ? 7 : -7);
    const elbow = { x: edge, y: lane }, end = { x: at, y: back };
    // Only the approach to the tag enters the board. Detour if a block or tag
    // on an upper layer interrupts that straight approach.
    const blocked = obstacles.some(({ box: b }) => at > b.x - 1 && at < b.x + b.w + 1
      && Math.min(lane, back) < b.y + b.h + 1 && Math.max(lane, back) > b.y - 1);
    const route = blocked ? routeAround({ at: elbow, side: 'left' }, { at: end, side: below ? 'bottom' : 'top' }, 1.5, obstacles, [], bounds)
      : [elbow, { x: at, y: lane }, end];
    if (!route && !live) throw new Error(`no clear route to port ${name}`);
    const lead = x > edge ? y + h / 2 : y + h;
    const path = live ? [{ x: middle, y: lead }, { x: edge, y: lead }, ...(route ?? [elbow, { x: at, y: lane }, end])]
      : [{ x: middle, y: below ? y + h : y }, ...route!];
    const d = 'M' + path.map(({ x, y }) => `${n(x)} ${n(y)}`).join('L');
    return `<g data-points="${esc(name)}"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"${live ? ' vector-effect="non-scaling-stroke"' : ''}/>` +
      `<path d="M${n(at)} ${n(tip)}L${n(at - 4.5)} ${n(back)}L${n(at + 4.5)} ${n(back)}Z" fill="${color}"/></g>`;
  }).join('');
}

export function drawBubble(bubble: Bubble, targets: Callout['targets'], frame: Rect, P: Palette, obstacles?: Obstacle[]) {
  const { lines, w, h } = layout(bubble.text);
  const x = frame.x + frame.w + GAP, y = frame.y + (frame.h - h) / 2, middle = x + w / 2;
  const pointers = bubblePointers({ frame, targets, obstacles }, { x, y, w, h }, P.text);
  const words = lines.map((line, i) => `<text x="${n(middle)}" y="${n(y + PAD + (i + .5) * LINE)}" text-anchor="middle" dominant-baseline="central" fill="${P.text}" font-family="${SANS}" font-size="${SIZE}" font-weight="700">${line.map((run) => run.code ? `<tspan font-family="${MONO}">${esc(run.text)}</tspan>` : esc(run.text)).join('')}</text>`).join('');
  return `<g class="scene-bubble">${pointers}<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="12" fill="${P.pillFill}" stroke="${P.text}" stroke-width="1.5"/>${words}</g>`;
}
