// Geometry: sizes, layer regions, the arrangement of a fresh board, and the
// least change that keeps a board consistent after an edit.
//
// A zone's layer 0 is its floor. Layers above it stack on top, each only as
// wide as what stands on it or higher, so the outline steps up to the left as a
// block's does. Inputs hang from their layer's top wall. Layer 1 also runs around the floor, as a gutter inside the zone's wall.
// Layers 2 and up are `islands` reaching from the top left corner. A zone
// without parts or inputs above its own layer is its floor under its title. An
// arm keeps its islands inside it instead. The result stands on the floor's
// bottom wall.
//
// The board's layers above its floor hold the statement, which is context
// for the work on the floor: its parts and inputs use a smaller scale.
// A box keeps its part's own size; `held` gives it in its
// holder's coordinates.
import { numeral } from '../../../core/notation.ts';
import { portKey } from '../../graph.ts';
import type { Machine, NodeId, Wire } from '../../graph.ts';
import type { Presentation, Pt, Rect, Size } from '../board.ts';
import type { PartInfo, Parts, PlugInfo } from './parts.ts';
import { floorInputOrder } from './floor-inputs.ts';
import { JOG } from './routing.ts';

export const K = {
  BH: 28, // a block's height
  SYMBOL: 16, // the connective's badge beside a block's name
  BW: 84, // a block's least width
  SOCK: 30, // the spacing of sockets on an edge
  PILL: 18, // a type pill's height
  STEP: 24, // the height of each step a block's inputs above its own layer stand on
  STEP_ROOM: 4, // between a step's walls and its tags
  PLUG_R: 4, // a plug's dot
  DOT_OUT: 3, // how far a tag's dot stands out from the edge
  FN_TAG: 22, // width of the sloped side port at a blueprint, Π or Build
  FN_APPROACH: 24, // straight run into a Build's function plug
  TITLE: 26, // a zone's title band
  TITLE_INSET: 9,
  ADD_PORT_SIZE: 18,
  ADD_PORT_INSET: 5,
  BUILD_CONTROL: 14,
  BUILD_CONTROL_ROOM: 28,
  PAD: 40, // a region's margin, wide enough for a wire
  BAND: 30, // layer 1's gutter beside and below the floor
  STEP_GUTTER: 36, // between a step's foot and the next step's tags
  GAPX: 30, // between blocks in a row
  GAPY: 64, // between rows: a wire run from outlet tags to input tags
  PORTS: 56, // the input tags and the first row's wire lanes
  RESULT: 46, // the row of the result tag at a floor's bottom
  // A Match is a small floor: a layer 1 band with its result type, then arms
  // standing between gutters that carry outside wires down to them.
  HEAD: 46, // the band and the lane under it
  ARM_SIDE: 22, // the outer gutters
  ARM_GUTTER: 32, // between arm columns
  ARM_FOOT: 24, // under the arms
  ARM_ROOM_TYPED_W: 407, // an empty arm in a board with a type input: wide enough to take a Prod pair drawn with its type tags
  ARMLESS_W: 150, // a Match with no arms is its band and a line saying so
  ARMLESS_BODY: 28,
  CHIP: 24, // the height of an arm's label and of the result badge's lane
  CHIP_GAP: 6, // between an arm's label and its input
  BADGE: 18, // the result type badge's height
  TAG_PAD: 10, // horizontal padding around a tag's label
  TAG_MARGIN: 12, // the least room between a port tag and the end of its frame
  // The board's two text sizes: names and values, and what stands beside them.
  NAME_FONT: 13,
  TAG_FONT: 12,
  TAG_LABEL_CHARS: 22, // the most monospace characters a compact label holds
  TYPEBOX: 16, // a port tag's type socket compartment
  STEM: 4, // the end of a tag no type wire reaches
  SLANT: 10, // a port tag's slanted end
  SHEET: 14, // a blueprint sheet's margin around what it is a blueprint of
  FLOOR_W: 660, // the least size of the board's floor: room to build
  FLOOR_H: 500,
  FLOOR_H_UNDER: 340, // under layers, which take part of the window
} as const;

// The scale of the statement above the board's floor, where it is context.
export const CONTEXT = 0.75;

export const textW = (s: string, size = 12) => [...s].length * size * 0.62;
export const tagTextW = (s: string) => textW(s, K.TAG_FONT);
export const pillW = (s: string) => tagTextW(s) + K.TAG_PAD;
export const portText = (p: PlugInfo) => p.showName && p.label ? `${p.label} : ${p.type ?? '?'}` : p.type ?? '?';
export const tagText = (p: PlugInfo) => p.bare ? '' : portText(p);
// An arm's label has room for its constructor and, zoomed in, the split type.
// Zoomed in, "case" stands on the constructor's line; zoomed out, above it.
export const chipW = (part: PartInfo) => Math.max(textW(`case ${part.title}`, K.NAME_FONT), textW(splitText(part))) + 12;
const splitText = (part: PartInfo) => part.compactTags ? [...part.scrutinee ?? ''].slice(0, K.TAG_LABEL_CHARS).join('') : part.scrutinee ?? '';
export const titleWidth = (part: PartInfo) => part.kind === 'arm' ? chipW(part) + K.CHIP_GAP : textW(part.title, K.NAME_FONT) + 2 * K.TITLE_INSET;
export const badgeText = (part: PartInfo) => part.result?.type ?? '?';
export const badgeW = (part: PartInfo) => 30 + Math.min(tagTextW(badgeText(part)), part.compactTags ? tagTextW('m') * K.TAG_LABEL_CHARS : Infinity);
// The result type badge uses spare space in the band before abbreviating.
export function badgeRect(part: PartInfo, w: number): Rect {
  const width = Math.max(badgeW(part), Math.min(w - titleWidth(part) - 24, 30 + tagTextW(badgeText(part))));
  return { x: w - 8 - width, y: (K.TITLE - K.BADGE) / 2 + 1, w: width, h: K.BADGE };
}

// The type socket of a zone's input, when it is shown: a λ's inferred
// parameter type is not an inlet to fill.
export function portType(part: PartInfo, o: PlugInfo): PlugInfo | undefined {
  const port = o.outlet?.kind === 'port' ? o.outlet.port : '';
  const t = part.sockets.find(s => s.socket?.kind === 'type' && s.socket.port === port);
  return t && (part.kind !== 'lambda' || t.wireable || t.wired) ? t : undefined;
}
// Port tags: one shape on every port, on blocks and zones alike: an end, the
// label, and a slanted end. The end is a type box, where the port's type wire
// ends, only on a port that has one or shows a sort; otherwise it is a stem.
// An input's tag stands on its edge, its wire entering at the top; an
// output's hangs from its edge, flipped, its wire leaving at the bottom. On a
// block or Match the inputs stand on the top edge and the output hangs from
// the bottom edge, both outside; a zone's inputs hang inside the top of their
// layer and its result stands inside the bottom of its floor. A blueprint or
// Π gives its output on the right, and a Build takes its function on the left.
// These side ports have a slanted end and no type label.
// A tag's `side` is the side its wire crosses.
export type TagSide = 'top' | 'bottom' | 'right';
export const isBoxed = (q: PlugInfo, typeSocket = false) => typeSocket || !!q.typeSlot;
export const endW = (boxed: boolean) => boxed ? K.TYPEBOX : K.STEM;
export const tagW = (text: string, compact = false, boxed = false) => endW(boxed) + K.SLANT + Math.min(pillW(text), compact ? K.TAG_PAD + K.TAG_LABEL_CHARS * tagTextW('m') : Infinity);

export const sortBadgeWidth = (level: number) => level < 2 ? 15 : 15 + 6 * String(level - 1).length;
export const tagCaption = (_q: PlugInfo, text: string) => text;
function plugTagW(q: PlugInfo, text: string, compact: boolean, typeSocket = false) {
  const boxed = isBoxed(q, typeSocket);
  if (q.layer === 0) return tagW(text, compact, boxed);
  const caption = tagCaption(q, text);
  // Only reserve a label lane for the caption and any badge drawn there.
  return endW(boxed) + K.SLANT + K.TAG_PAD + tagTextW(compact ? [...caption].slice(0, K.TAG_LABEL_CHARS).join('') : caption);
}
// A case's local goal is a destination, not a block annotation: keep it whole.
export const resultTyped = (part: PartInfo) => !!part.sockets.find(s => s.key === 'resultType' && !s.folded);
export const resultW = (part: PartInfo, result: PlugInfo) => plugTagW(result, portText(result), false, resultTyped(part));
const resultMargin = (part: PartInfo) => part.kind === 'arm' ? K.TAG_MARGIN + Math.abs(lean(false)) : K.PAD + 20;
// The type box or stem, at the tag's left end.
export const tagBox = (pill: Rect, unit = 1, boxed = true): Rect =>
  ({ x: pill.x, y: pill.y, w: endW(boxed) * unit, h: pill.h });
// The label's room, between the end and the slant.
export const tagLabel = (pill: Rect, boxed: boolean): Rect =>
  ({ x: pill.x + endW(boxed), y: pill.y, w: pill.w - endW(boxed) - K.SLANT, h: pill.h });
// JetBrains Mono, which draws tag labels, in em: brackets and bars reach 0.84
// above the baseline, and descenders 0.18 below it.
const MONO_INK = { above: 0.84, below: 0.18 };
// Where a tag's label is drawn, as the point on its alphabetic baseline, and
// the box its ink can cover. The ink, from bracket tops to descenders, is
// centred between the tag's top and bottom: a label pushed toward either edge
// runs its descenders or brackets into the outline. The label is placed by its
// alphabetic baseline because renderers disagree on where a `central` one lies.
export function tagLabelInk(room: Rect, text: string, size = K.TAG_FONT): { x: number; y: number; ink: Rect } {
  const x = room.x + room.w / 2, w = textW(text, size);
  const y = room.y + room.h / 2 + (MONO_INK.above - MONO_INK.below) / 2 * size;
  return { x, y, ink: { x: x - w / 2, y: y - MONO_INK.above * size, w, h: (MONO_INK.above + MONO_INK.below) * size } };
}
// Where a tag's wire meets it: the middle of its label on its free side, or
// the middle of its slanted end.
export function tagAnchor(pill: Rect, side: TagSide, boxed = false): Pt {
  const label = tagLabel(pill, boxed), my = pill.y + pill.h / 2;
  return side === 'top' ? { x: label.x + label.w / 2, y: pill.y } : side === 'bottom' ? { x: label.x + label.w / 2, y: pill.y + pill.h }
    : { x: pill.x + pill.w - K.SLANT / 2, y: my };
}
// How far right of its place a tag moves to put its wire point, rather than its
// outline, where its middle would be.
const lean = (boxed: boolean) => (K.SLANT - endW(boxed)) / 2;
// The outline of a tag beyond its end, clockwise from its top left. An
// input's long side is its bottom, an output's its top.
export function tagOutline(pill: Rect, side: TagSide, unit = 1, boxed = true, passthrough = false): Pt[] {
  const { x, y, w, h } = pill, b = x + endW(boxed) * unit, r = x + w, S = K.SLANT * unit;
  if (passthrough) return [{ x: b, y }, { x: r - S, y }, { x: r, y: y + h / 2 }, { x: r - S, y: y + h }, { x: b, y: y + h }];
  return side === 'top' ? [{ x: b, y }, { x: r - S, y }, { x: r, y: y + h }, { x: b, y: y + h }]
    : [{ x: b, y }, { x: r, y }, { x: r - S, y: y + h }, { x: b, y: y + h }];
}

const grownW = (short: number, full: number, room: number) => Math.max(short, Math.min(full, room));
export const socketTagW = (s: PlugInfo, compact: boolean) => plugTagW(s, tagText(s), compact, !!s.typeSlot);

// A blueprint's sheet around its block or zone, relative to the part's box,
// with room for the inputs standing on the part. The function it gives leaves
// the sheet's right side.
export function sheetOf(part: PartInfo, w: number, h: number): Rect | undefined {
  if (!part.blueprint) return undefined;
  const top = K.SHEET + headroom(part);
  return { x: -K.SHEET, y: -top, w: w + 2 * K.SHEET, h: h + top + K.SHEET };
}
// How many layers above its block or Match an input stands.
const rise = (part: PartInfo, s: PlugInfo) => part.shape === 'zone' ? 0 : Math.max(0, s.layer - part.layer);

// The inputs whose tags stand on a part's top edge, from the left: a block's or
// Match's sockets apart from a Build's function, the highest layer first, in
// declaration order within a layer; a λ's gaps.
export const topSockets = (part: PartInfo) => part.shape === 'zone' ? part.sockets.filter(s => s.socket?.kind === 'gap')
  : part.sockets.filter(s => s.socket?.kind !== 'fn' && s.socket?.kind !== 'motive').sort((a, b) => rise(part, b) - rise(part, a));

const NUMBER_STEP = 18, NUMBER_GAP = 4, NUMBER_TOP = NUMBER_STEP + 3;
const hasNumberControls = (part: PartInfo) => part.kind === 'const' && !part.locked
  && part.node.kind === 'const' && numeral(part.node.name);

// Number controls stand above the body. Keep that strip free even when the
// controls are temporarily hidden during a drag or at another layer.
export function numberControls(part: PartInfo & Rect, unit = 1): Rect[] {
  if (!hasNumberControls(part)) return [];
  const x = part.x + part.w / 2 - (NUMBER_STEP + NUMBER_GAP / 2) * unit;
  const y = part.y - NUMBER_TOP * unit, size = NUMBER_STEP * unit;
  return [x, x + (NUMBER_STEP + NUMBER_GAP) * unit].map(x => ({ x, y, w: size, h: size }));
}

// How far the input tags and controls on a part's top edge reach above it.
const headroom = (part: PartInfo) => {
  const sockets = topSockets(part);
  const controls = buildControlRoom(part) && sockets.length > 1 ? K.BUILD_CONTROL + 3 : 0;
  return Math.max(sockets.length ? K.PILL + rise(part, sockets[0]) * K.STEP + controls : 0,
    hasNumberControls(part) ? NUMBER_TOP + 1 : 0);
};

export function functionPort(wall: number, h: number, side: 'left' | 'right'): Rect {
  return { x: wall - (side === 'left' ? K.FN_TAG : 0), y: (h - K.PILL) / 2, w: K.FN_TAG, h: K.PILL };
}

export function functionAnchor(pill: Rect, side: 'left' | 'right'): Pt {
  return { x: side === 'left' ? pill.x + K.SLANT / 2 : pill.x + pill.w - K.SLANT / 2, y: pill.y + pill.h / 2 };
}

export function fnPlug(part: PartInfo, h: number): Pt | undefined {
  return part.sockets.some(s => s.socket?.kind === 'fn') ? functionAnchor(functionPort(0, h, 'left'), 'left') : undefined;
}

// The outside plug, relative to the part's box. The typed socket at the
// bottom inside a zone takes the body, not the whole function or Π type.
// A type block's tag names what it makes only as drawn (`named`): wires
// and layout keep to the width without the name, so naming it moves nothing.
type OutletPill = { rect: Rect } & (
  | { side: 'right'; text: ''; boxed: false }
  | { side: 'bottom'; text: string; boxed: boolean }
);
export function outletPill(part: PartInfo, w: number, h: number, named = false): OutletPill | undefined {
  const given = part.outlets.find(o => o.outlet?.kind === 'out');
  if (!given) return undefined;
  if (part.blueprint || part.kind === 'pi') {
    const wall = part.blueprint ? w + K.SHEET : w;
    return { text: '', boxed: false, side: 'right', rect: functionPort(wall, h, 'right') };
  }
  const out = named ? given : { ...given, makes: undefined };
  const text = tagText(out);
  const boxed = isBoxed(out, !!out.typeSlot);
  const compact = part.shape !== 'zone' && !!part.compactTags;
  let pw = plugTagW(out, text, compact, !!out.typeSlot);
  // A long type or a name stays about as wide as its block, clear of the
  // neighbors' tags.
  if (part.shape !== 'zone') pw = grownW(plugTagW({ ...out, makes: undefined }, text, compact, !!out.typeSlot),
    plugTagW(out, text, false, !!out.typeSlot), w - Math.max(endW(boxed), K.SLANT) + endW(boxed) + K.SLANT);
  const center = w / 2 - (pw - K.SLANT + endW(boxed)) / 2;
  return { text, boxed, side: 'bottom', rect: { x: center, y: h, w: pw, h: K.PILL } };
}

const clone = (r: Rect): Rect => ({ x: r.x, y: r.y, w: r.w, h: r.h });
export const inside = (r: Rect, p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const grown = (r: Rect, dx: number, dy: number): Rect => ({ x: r.x - dx, y: r.y - dy, w: r.w + 2 * dx, h: r.h + 2 * dy });

// The room a row of input tags needs along an edge.
const tagsWidth = (sockets: readonly PlugInfo[], compact: boolean) => sockets.reduce((a, s) => a + socketTagW(s, compact) + 4, 0);

// A block's or Match's inputs by the step they stand on, from the left: a
// staircase down to the inputs of its own layer on its top edge.
const terraces = (part: PartInfo) => [...Map.groupBy(topSockets(part), s => rise(part, s))];

// A step is only as wide as its tags.
const stepWidth = (sockets: readonly PlugInfo[], compact: boolean) => K.STEP_ROOM + tagsWidth(sockets, compact);

const buildControlRoom = (part: PartInfo) => part.kind === 'build' && !part.locked ? K.BUILD_CONTROL_ROOM : 0;
function blockTagsWidth(part: PartInfo) {
  const compact = !!part.compactTags;
  return terraces(part).reduce((w, [up, sockets]) => w + (up ? stepWidth(sockets, compact) : tagsWidth(sockets, compact)), buildControlRoom(part));
}

// Spare width goes to the inputs on the top edge, right of the steps.
function blockTagLayout(part: PartInfo, w: number) {
  let left = 0;
  const compact = !!part.compactTags;
  return terraces(part).flatMap(([up, sockets]) => {
    if (!up) return inputTagLayout(sockets, { x: left, y: 0, w: w - left - buildControlRoom(part) }, compact);
    const tags = inputTagLayout(sockets, { x: left + K.STEP_ROOM, y: -up * K.STEP, w: tagsWidth(sockets, compact) }, compact);
    left += stepWidth(sockets, compact);
    return tags;
  });
}

// Spare space on the edge is shared between the slots. Sort inlets use the
// type box, not the middle of the label.
function inputTagLayout(sockets: PlugInfo[], edge: { x: number; y: number; w: number }, compact: boolean, at: (s: PlugInfo) => number | undefined = () => undefined) {
  const y = edge.y - K.PILL;
  const extra = Math.max(0, edge.w - tagsWidth(sockets, compact)) / Math.max(1, sockets.length);
  let left = edge.x;
  return sockets.map(s => {
    const short = socketTagW(s, compact), slot = short + 4 + extra;
    const w = grownW(short, socketTagW(s, false), slot - 4);
    const boxed = isBoxed(s, !!s.typeSlot), end = endW(boxed);
    // The wire point, not the tag's outline, is centerd in the slot as far as
    // the tag stays inside it, so that a lone input stands over the output.
    const x = at(s), room = (slot - w) / 2;
    // Leaning stops at the edge's ends.
    const leant = Math.max(edge.x, Math.min(left + room + lean(boxed), Math.max(left + room, edge.x + edge.w - w)));
    const pill = { x: x === undefined ? leant : x - end - (w - end - K.SLANT) / 2, y, w, h: K.PILL };
    left += slot;
    return { s, pill, boxed, at: tagAnchor(pill, 'top', boxed) };
  });
}

// An arm's result stands under the input tag that feeds it when it has several
// inputs, so that their pipe drops straight: the centre of the floor would leave
// a step beside a tag that the title pushes aside. It stays within its margins.
export function resultPill(part: PartInfo, floor: Rect, result: PlugInfo, ctx?: Ctx): Rect {
  const w = resultW(part, result), boxed = isBoxed(result, resultTyped(part));
  const y = floor.y + floor.h - (bordered(part) ? K.PILL / 2 : K.PILL), pill = { x: floor.x + (floor.w - w) / 2 + lean(boxed), y, w, h: K.PILL };
  const feeder = ctx && part.kind === 'arm' ? ctx.links.find(l => l.to.node === part.id && l.to.port.kind === 'result' && l.from.node === part.id && l.from.port.kind === 'port') : undefined;
  const tags = feeder ? zonePortTags(ctx!, part) : [];
  const tag = feeder && tags.length > 1 ? tags.find(t => t.o.key === portKey(feeder.from.port) && t.o.layer === 0) : undefined;
  if (!tag) return pill;
  const x = tag.at.x - tagAnchor({ ...pill, x: 0, y: 0 }, 'top', boxed).x;
  const margin = resultMargin(part);
  return x < floor.x + margin || x + w > floor.x + floor.w - margin ? pill : { ...pill, x };
}

// A block's or Match's own size, from its name and input tags.
export function naturalSize(part: PartInfo): Size {
  const tags = blockTagsWidth(part);
  const title = Math.max(textW(part.title, K.NAME_FONT) + (part.symbol ? K.SYMBOL + 4 : 0) + 24, textW(part.lean ?? '') + 12);
  if (part.armless) return { w: Math.max(K.ARMLESS_W, tags, titleWidth(part) + badgeW(part) + 24), h: K.TITLE + K.ARMLESS_BODY };
  if (part.shape === 'match') return { w: Math.max(176, tags, titleWidth(part) + badgeW(part) + 24), h: K.HEAD + 46 };
  const result = !part.compactTags && part.outlets.find(q => q.key === 'out');
  const resultWidth = result && !part.blueprint ? socketTagW(result, false) : 0;
  return { w: Math.max(K.BW, title, tags, resultWidth), h: K.BH };
}

// The relative layer each part and input of a zone stands on.
const rel = (parts: Parts, zone: NodeId, layer: number) => Math.max(0, layer - (parts.byId.get(zone)?.layer ?? 0));

export interface LevelPlan {
  reference: Machine;
  solution: Ctx;
  supplied: ReadonlyMap<NodeId, { id: NodeId }>;
}

type StartingSize = { box: Size; floor?: Size; head: number };

export interface Ctx {
  parts: Parts; p: Presentation; children: Map<NodeId, NodeId[]>; links: readonly Wire[]; statement: number;
  floor?: Size; room?: boolean; scene?: boolean; sceneValues?: boolean;
  starting?: ReadonlyMap<NodeId, StartingSize>;
}

// `statement` is the scale of the statement above the floor; 1 where a board is about it.
export function context(parts: Parts, p: Presentation, wires: readonly Wire[], statement = CONTEXT): Ctx {
  const children = new Map<NodeId, NodeId[]>();
  for (const id of parts.order) {
    const up = parts.byId.get(id)!.holder;
    if (up === undefined) continue;
    if (!children.has(up)) children.set(up, []);
    children.get(up)!.push(id);
  }
  return { parts, p, children, links: wires, statement };
}

// The inputs of a zone by relative layer.
export function portLayers(ctx: Ctx, zone: NodeId): Map<number, PartInfo['outlets']> {
  const part = ctx.parts.byId.get(zone)!;
  const out = new Map<number, PartInfo['outlets']>();
  for (const o of part.outlets) {
    if (o.outlet?.kind !== 'port') continue;
    const r = rel(ctx.parts, zone, o.layer);
    if (!out.has(r)) out.set(r, []);
    out.get(r)!.push(o);
  }
  return out;
}

export const layerOfPart = (ctx: Ctx, id: NodeId) => {
  const part = ctx.parts.byId.get(id)!;
  const up = part.holder;
  return up === undefined || ctx.parts.byId.get(up)?.shape !== 'zone' ? 0 : rel(ctx.parts, up, part.layer);
};

// The scale of a region of a zone, and of the inputs on it.
export const regionUnit = (ctx: Ctx, zone: NodeId, r: number) => r >= 1 && ctx.parts.byId.get(zone)?.kind === 'machine' ? ctx.statement : 1;

// A part's scale relative to its holder: the statement's parts above the
// board's floor stand small, and what they hold follows them.
export function factor(ctx: Ctx, id: NodeId): number {
  const part = ctx.parts.byId.get(id);
  const up = part?.holder === undefined ? undefined : ctx.parts.byId.get(part.holder);
  return part?.locked && up?.kind === 'machine' ? regionUnit(ctx, up.id, layerOfPart(ctx, id)) : 1;
}
const scaled = (s: Size, f: number): Size => ({ w: s.w * f, h: s.h * f });
// A part's box in its holder's coordinates.
export function held(ctx: Ctx, id: NodeId, b: Rect = ctx.p.boxes[id]): Rect {
  const f = factor(ctx, id);
  return { x: b.x, y: b.y, w: b.w * f, h: b.h * f };
}

export const hasLayers = (floor: Rect | undefined) => !!floor && floor.y > K.TITLE + 0.5;
const banded = (ctx: Ctx, zone: NodeId) => hasLayers(ctx.p.floors[zone]);
export const terraced = (part: PartInfo) => part.shape === 'zone' && part.kind !== 'arm';
// Whether a part's border tags carry a value through: a plain λ zone has the
// same value on a pipe on both sides. A blueprint's or Π's input is only a
// parameter inside, and what leaves it comes from its side port.
export const passesThrough = (part: PartInfo) => part.kind === 'lambda' && !part.blueprint;
// Whether a part's port tags sit centred on its drawn borders: only where a
// pipe of the same value runs on both sides. Every other zone's tags, the
// board's, a blueprint's, a Π's and a Match arm's, stand inside their walls.
export const bordered = (part: PartInfo) => terraced(part) && passesThrough(part);
const bandTop = (part: PartInfo) => part.kind === 'machine' ? 0 : K.TITLE;
const body = (ctx: Ctx, zone: NodeId): Rect => {
  const b = ctx.p.boxes[zone], y = bandTop(ctx.parts.byId.get(zone)!);
  return { x: 0, y, w: b.w, h: b.h - y };
};

// A layer's whole area in zone coordinates; the areas of higher layers stand on it.
export function layerRect(ctx: Ctx, zone: NodeId, r: number): Rect | undefined {
  if (r === 0) return ctx.p.floors[zone];
  if (r === 1) return banded(ctx, zone) ? body(ctx, zone) : undefined;
  return ctx.p.islands[zone]?.[r - 2];
}

// Where a layer's own region starts: under the layer above it.
export function regionTop(ctx: Ctx, zone: NodeId, r: number): number {
  const above = ctx.p.islands[zone]?.[r - 1];
  if (r >= 1 && above) return above.y + above.h;
  return layerRect(ctx, zone, r)?.y ?? K.TITLE;
}

// The top layer at a point in zone coordinates.
export function layerAt(ctx: Ctx, zone: NodeId, at: Pt): number {
  if (ctx.parts.byId.get(zone)?.shape !== 'zone') return 0;
  const floor = ctx.p.floors[zone];
  if (floor && inside(floor, at)) return 0;
  const islands = ctx.p.islands[zone] ?? [];
  for (let i = islands.length - 1; i >= 0; i--) if (inside(islands[i], at)) return i + 2;
  return banded(ctx, zone) ? 1 : 0;
}

// The relative layers a zone needs: those of its parts and inputs.
function neededLayers(ctx: Ctx, zone: NodeId): number {
  let top = 0;
  for (const id of ctx.children.get(zone) ?? []) top = Math.max(top, layerOfPart(ctx, id));
  for (const r of portLayers(ctx, zone).keys()) top = Math.max(top, r);
  return top;
}

const stepGutter = (ctx: Ctx, zone: NodeId, r: number, top = (ctx.p.islands[zone]?.length ?? 0) + 1) =>
  r > 0 && r < top && terraced(ctx.parts.byId.get(zone)!) ? K.STEP_GUTTER * regionUnit(ctx, zone, r) : 0;

// The head of a layer's region: a gutter under the step above, then its input row or margin.
export const headOf = (ctx: Ctx, zone: NodeId, r: number, top?: number) =>
  stepGutter(ctx, zone, r, top) + (portLayers(ctx, zone).has(r) ? K.PORTS : 14) * regionUnit(ctx, zone, r);

// Dependency rows: a part sits below the parts that feed it.
function flow(ctx: Ctx, zone: NodeId, ids: NodeId[], sizes: Map<NodeId, Size>, u = 1): { w: number; h: number; at: Map<NodeId, Pt> } {
  const aside = ids.filter(id => besideBuilds(ctx, id, ids));
  if (aside.length && aside.length < ids.length) {
    const others = ids.filter(id => !aside.includes(id));
    return paired(ctx, zone, aside, others, sizes, u) ?? flank(ctx, flow(ctx, zone, aside, sizes, u), flow(ctx, zone, others, sizes, u), sizes, u);
  }
  const set = new Set(ids);
  const top = (id: NodeId): NodeId | undefined => {
    const seen = new Set<NodeId>();
    for (let cur: NodeId | undefined = id; cur !== undefined && !seen.has(cur); cur = ctx.parts.byId.get(cur)?.holder) {
      seen.add(cur);
      if (ctx.parts.byId.get(cur)?.holder === zone) return set.has(cur) ? cur : undefined;
    }
  };
  const sources = new Map<NodeId, Set<NodeId>>(ids.map(id => [id, new Set()]));
  const exit = new Map<NodeId, { to: NodeId; slot: number } | null>();
  const typesResult = new Set(ctx.links.filter(w => w.to.node === zone && w.to.port.kind === 'resultType').map(w => w.from.node));
  for (const w of ctx.links) {
    const a = top(w.from.node), b = top(w.to.node);
    if (a && b && a !== b) sources.get(b)!.add(a);
    if (a !== undefined && a === w.from.node) {
      const slot = b && b === w.to.node ? topSockets(ctx.parts.byId.get(b)!).findIndex(s => s.key === portKey(w.to.port)) : -1;
      exit.set(a, b && slot >= 0 && !exit.has(a) ? { to: b, slot } : null);
    }
  }
  const row = new Map<NodeId, number>();
  for (let round = 0; round <= ids.length; round++) {
    let changed = false;
    for (const id of ids) {
      const want = Math.max(0, ...[...sources.get(id)!].map(s => (row.get(s) ?? 0) + 1));
      if (want !== row.get(id) && round < ids.length) { row.set(id, Math.min(want, ids.length)); changed = true; }
    }
    if (!changed) break;
  }
  const rows: NodeId[][] = [];
  for (const id of ids) (rows[row.get(id) ?? 0] ??= []).push(id);
  const at = new Map<NodeId, Pt>();
  let y = 0, w = 0;
  const widths: number[] = [];
  const center = new Map<NodeId, number>();
  for (const r of rows.filter(Boolean)) {
    // Order by where the sources stand, to keep wires short. What types the
    // result stands first: that wire runs down the left, past the others'.
    const bary = (id: NodeId) => {
      if (typesResult.has(id)) return -Number.MAX_VALUE;
      const xs = [...sources.get(id)!].flatMap(s => center.has(s) ? [center.get(s)!] : []);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Infinity;
    };
    r.sort((a, b) => bary(a) - bary(b));
    // Tied siblings feeding a single block stand in the order of its inlets.
    // Keep the upstream ordering when those siblings have distinct sources.
    for (let i = 1; i < r.length; i++) for (let j = i; j > 0; j--) {
      const a = r[j - 1], b = r[j], p = exit.get(a), q = exit.get(b);
      if (!p || !q || p.to !== q.to || p.slot <= q.slot || bary(a) !== bary(b)) break;
      [r[j - 1], r[j]] = [b, a];
    }
    let x = 0, h = 0;
    for (const id of r) {
      const s = scaled(sizes.get(id)!, factor(ctx, id));
      const e = extent(ctx, id, { x: 0, y: 0, ...s });
      at.set(id, { x: x - e.x, y: y - e.y });
      center.set(id, x - e.x + s.w / 2);
      x += e.w + K.GAPX * u;
      h = Math.max(h, e.h);
    }
    widths.push(x - K.GAPX * u);
    w = Math.max(w, x - K.GAPX * u);
    y += h + K.GAPY * u;
  }
  // Center each row.
  let i = 0;
  for (const r of rows.filter(Boolean)) {
    const dx = (w - widths[i++]) / 2;
    for (const id of r) at.get(id)!.x += dx;
  }
  return { w: Math.max(0, w), h: Math.max(0, y - K.GAPY * u), at };
}

const portInset = (part: PartInfo) => part.kind === 'arm' ? K.TITLE_INSET : K.PAD;
// The exposed top wall shares its ends with the zone title and input button.
const addPortSpace = (part: PartInfo) => !part.locked && (part.kind === 'lambda' || part.kind === 'pi') ? K.ADD_PORT_SIZE + 2 * K.ADD_PORT_INSET : 0;
// What a zone's title and input button take of its top step.
const titleRail = (part: PartInfo) => part.kind === 'machine' ? 0 : titleWidth(part) + addPortSpace(part);
// An arm keeps its inputs centerd, with room for its label beside them.
// A zone's one input is centerd, so it keeps as much room on both sides.
const titleRailExtra = (part: PartInfo) => part.kind === 'machine' ? 0
  : part.kind === 'arm' ? 2 * titleWidth(part) + addPortSpace(part)
  : part.outlets.filter(o => o.outlet?.kind === 'port').length === 1 ? 2 * Math.max(titleWidth(part), addPortSpace(part))
  : titleWidth(part) + addPortSpace(part);
// The layer whose first input an arm's label stands beside: the highest, whose
// wall is the arm's outer one.
const chipLayer = (ctx: Ctx, part: PartInfo) => part.kind !== 'arm' ? undefined : [...portLayers(ctx, part.id).keys()].sort((a, b) => b - a)[0];
export function armChip(ctx: Ctx, part: PartInfo, w: number, ports: ReturnType<typeof zonePortTags>): Rect {
  const first = ports.find(t => t.o.layer - part.layer === chipLayer(ctx, part));
  const cw = chipW(part);
  return first ? { x: first.pill.x - K.CHIP_GAP - cw, y: first.pill.y, w: cw, h: K.CHIP } : { x: (w - cw) / 2, y: 0, w: cw, h: K.CHIP };
}
const portW = (part: PartInfo, o: PlugInfo) => {
  const type = portType(part, o);
  return plugTagW(o, portText(o), false, !!type && !type.folded);
};
const portsWidth = (part: PartInfo, ports: PartInfo['outlets'] | undefined, u = 1) =>
  (ports ?? []).reduce((a, p) => a + (portW(part, p) + 12) * u, 0);
const islandRailWidth = (part: PartInfo, ports: PartInfo['outlets'] | undefined, u = 1) =>
  ports?.length ? portsWidth(part, ports, u) + (2 * portInset(part) - 12) * u : 0;

// Where a zone with one input has it and its result: the x of the result's
// plug, which the input's plug takes too, so that a column between them is straight.
function column(ctx: Ctx, part: PartInfo): number | undefined {
  const result = part.sockets.find(s => s.key === 'result');
  const floor = ctx.p.floors[part.id];
  if (!result || !floor || part.outlets.filter(o => o.outlet?.kind === 'port').length !== 1) return;
  return tagAnchor(resultPill(part, floor, result), 'top', isBoxed(result, resultTyped(part))).x;
}

export function zonePortTags(ctx: Ctx, part: PartInfo) {
  const goal = column(ctx, part);
  return [...portLayers(ctx, part.id)].flatMap(([r, ports]) => {
    const above = r > 0 ? ctx.p.islands[part.id]?.[r - 1] : undefined;
    const rail = r === 0 ? ctx.p.floors[part.id] : above ?? layerRect(ctx, part.id, r) ?? ctx.p.floors[part.id];
    const topWall = !above && r === (banded(ctx, part.id) ? 1 : 0);
    const u = regionUnit(ctx, part.id, r);
    const gutter = stepGutter(ctx, part.id, r);
    // A lower layer's row under a step has no wall to sit on.
    const y = (topWall ? 0 : regionTop(ctx, part.id, r) + gutter) - (bordered(part) && !gutter ? K.PILL * u / 2 : 0);
    const opening = r === 0 && part.kind === 'machine' ? ctx.p.floorInputs : undefined;
    const inset = portInset(part) * u;
    let ordered = ports, gap = 0, slot = 0;
    if (opening) {
      const rank = new Map(opening.order.map((key, i) => [key, i]));
      ordered = ports.toSorted((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity));
      const spread = Math.min(rail.w, opening.width) - 2 * inset;
      const spare = spread - portsWidth(part, ports, u) + 12 * u;
      gap = Math.max(0, spare) / (ports.length + 1);
      // On scene rails, a caption change must not redock its neighbors. Use
      // fixed wire columns wherever the tags fit in equal slots.
      if (ctx.scene && spread / ports.length >= Math.max(...ports.map(o => (portW(part, o) + 18) * u))) slot = spread / ports.length;
    }
    const width = portsWidth(part, ports, u) - 12 * u;
    // The wire points are centerd on the rail, as the result's is.
    const first = ordered[0], type = portType(part, first);
    const shift = lean(isBoxed(first, !!type && !type.folded)) * u;
    const centered = (rail.w - width) / 2 + shift;
    const offset = (part.kind === 'arm' ? r === chipLayer(ctx, part) : topWall && part.kind !== 'machine')
      ? Math.max(titleWidth(part), Math.min(centered, rail.w - width - addPortSpace(part))) : centered;
    // A step starts at the left, clear of the title it holds.
    const step = r > 0 && terraced(part) && banded(ctx, part.id);
    let x = rail.x + (opening ? inset + gap + shift : step ? topWall && part.kind !== 'machine' ? titleWidth(part) : inset : offset);
    const tags = ordered.map((o, i) => {
      const text = portText(o), w = portW(part, o);
      const type = portType(part, o), boxed = isBoxed(o, !!type && !type.folded);
      const anchor = tagAnchor({ x: 0, y: 0, w, h: K.PILL }, 'bottom', boxed);
      if (slot) x = rail.x + inset + (i + 0.5) * slot - anchor.x * u;
      // An island stands over the column itself; elsewhere the tag moves to it,
      // short of the zone's title and input button.
      if (goal !== undefined && !above && r <= (step ? 0 : 1) && part.kind !== 'arm') {
        const least = topWall && part.kind !== 'machine' ? rail.x + titleWidth(part) : rail.x;
        x = Math.max(least, Math.min(goal - anchor.x * u, rail.x + rail.w - w * u - addPortSpace(part)));
      }
      const pill = { x, y, w: w * u, h: K.PILL * u };
      const at = { x: x + anchor.x * u, y: y + pill.h };
      x += (w + 12) * u + gap;
      return { o, pill, at, text, u, boxed };
    });
    if (opening?.approaches || opening?.beyond || opening?.columns) {
      // Make room without reordering or overlapping the tags. Like adjacent
      // block sockets, two aligned columns can share a more compact gap.
      const gapAfter = (i: number) => opening.columns?.[tags[i]?.o.key] !== undefined && opening.columns?.[tags[i + 1]?.o.key] !== undefined ? 3 : 12;
      const shift = (tag: typeof tags[number], dx: number) => { tag.pill.x += dx; tag.at.x += dx; };
      let right = rail.x + rail.w - K.TAG_MARGIN;
      for (let i = tags.length - 1; i >= 0; i--) {
        const tag = tags[i], limit = opening.columns?.[tag.o.key] ?? opening.approaches?.[tag.o.key] ?? Infinity;
        shift(tag, Math.min(0, rail.x + limit - tag.at.x, right - tag.pill.x - tag.pill.w));
        right = tag.pill.x - gapAfter(i - 1);
      }
      let left = rail.x + K.TAG_MARGIN;
      for (const [i, tag] of tags.entries()) {
        const limit = opening.columns?.[tag.o.key] ?? opening.beyond?.[tag.o.key] ?? -Infinity;
        shift(tag, Math.max(0, left - tag.pill.x, rail.x + limit - tag.at.x));
        left = tag.pill.x + tag.pill.w + gapAfter(i);
      }
    }
    // The opening rail's own alignments and approach limits come first.
    const fixed = (key: string) => opening?.columns?.[key] !== undefined || opening?.approaches?.[key] !== undefined || opening?.beyond?.[key] !== undefined;
    if (tags.length) {
      // Let a tag meet a nearby inlet on its own row without moving any
      // type-building block out of the left-hand column or reordering tags.
      // Off a step, it stays clear of the title and the frame's end.
      const floor = ctx.p.floors[part.id];
      const last = tags.at(-1)!.pill;
      const end = step ? floor.x + floor.w - addPortSpace(part) : rail.x + rail.w - Math.max(K.TAG_MARGIN * u, addPortSpace(part));
      const spare = Math.max(0, end - last.x - last.w);
      const titled = part.kind === 'arm' ? r === chipLayer(ctx, part) : topWall && part.kind !== 'machine';
      // Reached in board units, as the inlet may be on a larger block.
      const reach = KINK_REACH * Math.max(u, 1);
      let left = step ? tags[0].pill.x - K.PAD * u / 2 : Math.min(tags[0].pill.x, rail.x + (titled ? titleWidth(part) : K.TAG_MARGIN * u));
      // Tags already closer than the usual gap, as aligned columns are, keep theirs.
      const gaps = tags.map((tag, i) => Math.min(4 * u, (tags[i + 1]?.pill.x ?? Infinity) - tag.pill.x - tag.pill.w));
      const out = ctx.links.filter(w => w.from.node === part.id), typed = ctx.links.filter(w => w.to.node === part.id && w.to.port.kind === 'type');
      for (const [i, tag] of tags.entries()) {
        // How far the tag would move to line up each of its pipes.
        const offsets: number[] = [];
        for (const wire of out) {
          if (portKey(wire.from.port) !== tag.o.key) continue;
          const to = ctx.parts.byId.get(wire.to.node), box = ctx.p.boxes[wire.to.node];
          if (to?.holder !== part.id || to.shape === 'zone' || !box) continue;
          const socket = blockTagLayout(to, box.w).find(q => q.s.key === portKey(wire.to.port));
          if (socket?.s.layer !== tag.o.layer) continue;
          offsets.push(box.x + socket.at.x * factor(ctx, to.id) - tag.at.x);
        }
        // A type built on this row drops into the tag's type box.
        for (const wire of tag.boxed ? typed : []) {
          const port = tag.o.outlet;
          if (wire.to.node !== part.id || wire.to.port.kind !== 'type' || port?.kind !== 'port' || wire.to.port.port !== port.port || wire.from.port.kind !== 'out') continue;
          const source = ctx.parts.byId.get(wire.from.node), box = ctx.p.boxes[wire.from.node];
          const outlet = source?.holder === part.id && box && outletPill(source, box.w, box.h);
          if (!outlet || outlet.side !== 'bottom' || !source || box.y > tag.pill.y) continue;
          const typeBox = tagBox(tag.pill, u);
          offsets.push(box.x + tagAnchor(outlet.rect, 'bottom', outlet.boxed).x * factor(ctx, source.id) - typeBox.x - typeBox.w / 2);
        }
        if (fixed(tag.o.key)) offsets.length = 0;
        const next = tags[i + 1]?.pill, right = next ? next.x - gaps[i] - tag.pill.w : tag.pill.x + spare;
        const clamp = (by: number) => Math.max(left, Math.min(right, tag.pill.x + by));
        // It lines up the nearest pipe it can reach in full; a tag that
        // cannot keeps its place rather than leave a smaller step.
        const nearest = offsets.sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? Infinity;
        let want = offsets.find(d => Math.abs(d) <= reach && Math.abs(clamp(d) - tag.pill.x - d) <= STRAIGHT) ?? 0;
        // If a type already comes sideways from the step above, give its short
        // run room to turn rather than moving the type block over this tag.
        if (step && above && tag.boxed && Math.abs(nearest) > reach) {
          const port = tag.o.outlet;
          const wire = ctx.links.find(w => w.to.node === part.id && w.to.port.kind === 'type' && port?.kind === 'port'
            && w.to.port.port === port.port && w.from.port.kind === 'out');
          const source = wire && ctx.parts.byId.get(wire.from.node), box = wire && ctx.p.boxes[wire.from.node];
          const outlet = source?.holder === part.id && box && outletPill(source, box.w, box.h);
          if (outlet && outlet.side === 'bottom' && source && box) {
            const gap = box.x + tagAnchor(outlet.rect, 'bottom', outlet.boxed).x * factor(ctx, source.id) - tag.pill.x - K.TYPEBOX * u / 2;
            if (Math.abs(gap) >= JOG - 4 * u && Math.abs(gap) < JOG) want = gap - Math.sign(gap) * JOG;
          }
        }
        const x = clamp(want);
        const dx = x - tag.pill.x;
        tag.pill.x = x;
        tag.at.x += dx;
        left = x + tag.pill.w + gaps[i];
      }
    }
    return tags;
  });
}

export function topTagLayout(ctx: Ctx, part: PartInfo, w: number, portTags?: ReturnType<typeof zonePortTags>) {
  if (part.shape !== 'zone') return blockTagLayout(part, w);
  const sockets = topSockets(part);
  if (!sockets.length) return [];
  const xs = new Map((portTags ?? zonePortTags(ctx, part)).map(({ o, at }) => [o.key, at.x]));
  return inputTagLayout(sockets, { x: 0, y: 0, w }, false, s => s.socket?.kind === 'gap' ? xs.get(portKey({ kind: 'port', port: s.socket.port })) : undefined);
}

// Whether the board takes a type as an input. Its blocks then carry type tags that make them wider.
// A blueprint whose function only goes to Builds beside it stands to their
// left, where their function plugs are, out of the way of the pipes between
// the inputs and the Builds.
function besideBuilds(ctx: Ctx, id: NodeId, ids: readonly NodeId[]) {
  const part = ctx.parts.byId.get(id)!;
  if (!part.blueprint || part.shape !== 'zone') return false;
  const uses = ctx.links.filter(w => w.from.node === id && w.from.port.kind === 'out');
  return uses.length > 0 && uses.every(w => w.to.port.kind === 'fn' && ids.includes(w.to.node));
}

// The blueprints, then the rest, with the first Build's function plug level
// with the output of the nearest blueprint that feeds it, so that their pipe is
// straight. Without such a pair, each group is centred on the taller.
function flank(ctx: Ctx, left: ReturnType<typeof flow>, right: ReturnType<typeof flow>, sizes: Map<NodeId, Size>, u: number): ReturnType<typeof flow> {
  const gap = 2 * K.GAPX * u;
  // Both plugs are halfway down their part's box.
  const mid = (f: ReturnType<typeof flow>, id: NodeId) => f.at.get(id)!.y + sizes.get(id)!.h * factor(ctx, id) / 2;
  const pairs = ctx.links.filter(w => w.to.port.kind === 'fn' && left.at.has(w.from.node) && right.at.has(w.to.node))
    .map(w => ({ from: mid(left, w.from.node), to: mid(right, w.to.node), a: left.at.get(w.from.node)!, b: right.at.get(w.to.node)! }))
    .sort((p, q) => p.b.y - q.b.y || p.b.x - q.b.x || q.a.x - p.a.x);
  const centred = (left.h - right.h) / 2;
  const drop = pairs.length ? pairs[0].from - pairs[0].to : centred;
  const dy = { left: Math.max(0, -drop), right: Math.max(0, drop) };
  const moved = (f: ReturnType<typeof flow>, x: number, y: number) => [...f.at].map(([id, at]): [NodeId, Pt] => [id, { x: at.x + x, y: at.y + y }]);
  return { w: left.w + gap + right.w, h: Math.max(dy.left + left.h, dy.right + right.h),
    at: new Map([...moved(left, 0, dy.left), ...moved(right, left.w + gap, dy.right)]) };
}

// Several blueprints each stand before their own Builds, one pair after
// another, so that no function pipe passes another blueprint. A Build that
// takes its function from another stands below it and to its right, clear for
// the pipes into both. What takes from the pairs stands under the last one.
// Not for boards where something else feeds a pair's Builds.
function paired(ctx: Ctx, zone: NodeId, blueprints: NodeId[], others: NodeId[], sizes: Map<NodeId, Size>, u: number): ReturnType<typeof flow> | undefined {
  if (blueprints.length < 2) return;
  const taken = new Set<NodeId>(blueprints);
  // Each blueprint's Builds, by how far down its chain they are.
  const chains = blueprints.map(blueprint => {
    const steps: NodeId[][] = [];
    for (let from = [blueprint]; from.length;) {
      from = others.filter(id => !taken.has(id) && ctx.links.some(w => w.to.node === id && w.to.port.kind === 'fn' && from.includes(w.from.node)));
      for (const id of from) taken.add(id);
      if (from.length) steps.push(from);
    }
    return steps;
  });
  const rest = others.filter(id => !taken.has(id));
  if (ctx.links.some(w => rest.includes(w.from.node) && taken.has(w.to.node))) return;
  const stairs = (steps: NodeId[][]): ReturnType<typeof flow> => {
    const at = new Map<NodeId, Pt>();
    let x = 0, y = 0, h = 0;
    for (const step of steps) {
      let deepest = 0;
      for (const id of step) {
        const e = extent(ctx, id, { x: 0, y: 0, ...scaled(sizes.get(id)!, factor(ctx, id)) });
        at.set(id, { x: x - e.x, y: y - e.y });
        x += e.w + K.GAPX * u;
        deepest = Math.max(deepest, e.h);
      }
      h = y + deepest;
      y = h + K.GAPY * u;
    }
    return { w: x - K.GAPX * u, h, at };
  };
  const at = new Map<NodeId, Pt>();
  let x = 0, h = 0, last = 0;
  for (const [i, blueprint] of blueprints.entries()) {
    const own = flow(ctx, zone, [blueprint], sizes, u), builds = stairs(chains[i]);
    const pair = flank(ctx, own, builds, sizes, u);
    for (const [id, p] of pair.at) at.set(id, { x: p.x + x, y: p.y });
    last = x + pair.w - builds.w;
    x += pair.w + 2 * K.GAPX * u;
    h = Math.max(h, pair.h);
  }
  let w = x - 2 * K.GAPX * u;
  if (rest.length) {
    const under = flow(ctx, zone, rest, sizes, u);
    for (const [id, p] of under.at) at.set(id, { x: p.x + last, y: p.y + h + K.GAPY * u });
    w = Math.max(w, last + under.w);
    h += K.GAPY * u + under.h;
  }
  return { w, h, at };
}

// The room a λ with something left to build opens with: enough for an empty
// one placed inside it, and clear space beside and under what it already holds.
const ROOM = { w: 480, h: 460, side: 160, under: 120 };

const typedRoom = (ctx: Ctx) => {
  const root = ctx.parts.order.find(id => ctx.parts.byId.get(id)!.kind === 'machine');
  return root !== undefined && [...portLayers(ctx, root).keys()].some(r => r > 0);
};

// Lays out a zone and everything in it from scratch.
function arrangeZone(ctx: Ctx, zone: NodeId): Size {
  const part = ctx.parts.byId.get(zone)!;
  const kids = ctx.children.get(zone) ?? [];
  const sizes = new Map<NodeId, Size>();
  for (const id of kids) sizes.set(id, arrangePart(ctx, id));
  const ports = portLayers(ctx, zone);
  const top = neededLayers(ctx, zone);
  const u = (r: number) => regionUnit(ctx, zone, r);
  const by = new Map<number, NodeId[]>();
  for (const id of kids) {
    const r = layerOfPart(ctx, id);
    if (!by.has(r)) by.set(r, []);
    by.get(r)!.push(id);
  }
  const flows = new Map<number, ReturnType<typeof flow>>();
  const { starting } = ctx, start = starting?.get(zone);
  const unfinished = (ids: NodeId[]) => start && ids.some(id => !starting?.has(id));
  // Leave a normal gap on either side of the work still to place, and
  // share a row gap above and below it. Don't pad every enclosing zone too.
  const work = (ids: NodeId[], unit: number) => {
    const row = flow(ctx, zone, ids, sizes, unit);
    if (unfinished(ids)) {
      row.w += 2 * K.GAPX;
      row.h += K.GAPY;
      for (const at of row.at.values()) { at.x += K.GAPX; at.y += K.GAPY / 2; }
    }
    return row;
  };
  for (let r = 0; r <= top; r++) flows.set(r, work(by.get(r) ?? [], u(r)));
  // The player's parts above the board's floor stand in a row of their own,
  // between the statement and the floor.
  const fixed = (id: NodeId) => !!ctx.parts.byId.get(id)!.locked;
  const one = by.get(1) ?? [];
  if (part.kind === 'machine' && one.some(fixed) && !one.every(fixed)) {
    const said = flow(ctx, zone, one.filter(fixed), sizes, u(1)), own = work(one.filter(id => !fixed(id)), 1);
    const w = Math.max(said.w, own.w);
    flows.set(1, { w, h: said.h + K.GAPY + own.h, at: new Map([
      // Spare space for the player's row must not pull the statement away from its inputs.
      ...[...said.at].map(([id, at]): [NodeId, Pt] => [id, { x: at.x + (start ? 0 : (w - said.w) / 2), y: at.y }]),
      ...[...own.at].map(([id, at]): [NodeId, Pt] => [id, { x: at.x + (w - own.w) / 2, y: at.y + said.h + K.GAPY }]),
    ]) });
  }
  // A floor input needs its own row even if it rises when connected.
  const head = (r: number) => Math.max(headOf(ctx, zone, r, top), r ? 0 : start?.head ?? 0);
  const contentW = (r: number) => Math.max(flows.get(r)!.w, portsWidth(part, ports.get(r), u(r)));
  const result = part.sockets.find(s => s.key === 'result');
  const flowH = flows.get(0)!.h;
  const emptyLambda = part.kind === 'lambda' && flowH === 0 && !result?.wired;
  const machine = part.kind === 'machine';
  // Scenes do not need to reserve placement space for a polymorphic pair.
  const armWidth = part.kind === 'arm' && flowH === 0 ? (!ctx.scene && typedRoom(ctx) ? K.ARM_ROOM_TYPED_W : 180) : 150;
  const least = machine ? ctx.floor?.w ?? K.FLOOR_W : emptyLambda ? 300 : armWidth;
  // A board with a statement above its floor is already large.
  const unbuilt = ctx.room && !typedRoom(ctx) && part.kind === 'lambda' && (!result?.wired || kids.some(id => ctx.parts.byId.get(id)!.sockets.some(s => !s.wired && !s.folded)));
  const floorW = Math.max(least, start?.floor?.w ?? 0, unbuilt ? Math.max(ROOM.w, flows.get(0)!.w && contentW(0) + 2 * ROOM.side) : 0, contentW(0) + 2 * K.PAD, (top === 0 || part.kind === 'arm') && ports.has(0) ? portsWidth(part, ports.get(0)) + titleRailExtra(part) : 0,
    result ? resultW(part, result) + 2 * resultMargin(part) : 0);
  const workSpace = flowH === 0 ? part.kind === 'arm' ? 10 : 30 : result?.wired ? 0 : 16;
  // An arm still to be built opens with room for a couple of blocks in a row.
  const emptyArm = !ctx.scene && part.kind === 'arm' && flowH === 0 && !result?.wired;
  // Scene boards are packed to their contents. Leave a badge-length run
  // before the result instead of ending the last row just above its tag.
  const resultRoom = K.RESULT + (machine && ctx.sceneValues && !ctx.floor && result?.wired && result.layer === part.layer ? 34 : 0);
  const floorH = Math.max(start?.floor?.h ?? 0, emptyLambda ? 264 : emptyArm ? 200 : machine ? ctx.floor?.h ?? (top ? K.FLOOR_H_UNDER : K.FLOOR_H) : 0, head(0) + flowH + resultRoom + workSpace,
    unbuilt ? Math.max(ROOM.h, flowH && head(0) + flowH + K.RESULT + ROOM.under) : 0);
  // The starting floor can already be larger than its finished contents.
  if (unfinished(by.get(0) ?? [])) {
    const spare = floorH - head(0) - flowH - K.RESULT;
    for (const at of flows.get(0)!.at.values()) at.y += spare / 2;
  }
  const titleW = titleWidth(part);
  const place = (r: number, x: number, y: number, w: number) => {
    const f = flows.get(r)!;
    for (const [id, at] of f.at) ctx.p.boxes[id] = { x: x + (w - f.w) / 2 + at.x, y: y + at.y, ...sizes.get(id)! };
  };
  if (top === 0) {
    const w = Math.max(floorW, titleW);
    ctx.p.floors[zone] = { x: 0, y: K.TITLE, w, h: floorH };
    delete ctx.p.islands[zone];
    place(0, 0, K.TITLE + head(0), w);
    return { w, h: K.TITLE + floorH };
  }
  // Islands nest at the top: layer r's own region is under layer r + 1's.
  const regionH = (r: number) => head(r) + flows.get(r)!.h + (machine && r === 1 ? 18 : 12 * u(r));
  const islands: Rect[] = [];
  let islandW = 0;
  const widths = new Map<number, number>();
  for (let r = top; r >= 2; r--) {
    // An arm's island also carries the input tags of the layer below it.
    const width = terraced(part) ? contentW(r) + 2 * K.PAD * u(r) + (r === top ? titleRail(part) : 0)
      : Math.max(contentW(r) + (2 * K.PAD + (ports.has(r) ? 60 : 0)) * u(r), islandRailWidth(part, ports.get(r - 1), u(r - 1)));
    islandW = Math.max(islandW, width + (terraced(part) ? 0 : (r - 2) * 16 * u(r)));
    widths.set(r, islandW);
  }
  let y = 0;
  const tops = new Map<number, number>();
  for (let r = top; r >= 2; r--) {
    tops.set(r, y);
    y += regionH(r);
  }
  for (let r = 2; r <= top; r++) {
    const h = tops.get(r)! + regionH(r);
    islands[r - 2] = terraced(part) ? { x: 0, y: 0, w: widths.get(r)!, h } : { x: titleW + (r - 2) * 8 * u(r), y: 0, w: islandW - (r - 2) * 16 * u(r), h };
  }
  const oneTop = Math.max(bandTop(part), y);
  const floorY = oneTop + regionH(1);
  const bandInset = (machine ? K.BAND : 0) + K.PAD * u(1);
  const w = Math.max(floorW + 2 * K.BAND, contentW(1) + 2 * bandInset, (terraced(part) ? 0 : titleW) + islandW + K.BAND,
    top === 1 && ports.has(1) ? portsWidth(part, ports.get(1), u(1)) + titleRailExtra(part) : 0);
  ctx.p.floors[zone] = { x: K.BAND, y: floorY, w: w - 2 * K.BAND, h: floorH };
  if (islands.length) ctx.p.islands[zone] = islands; else delete ctx.p.islands[zone];
  // A step's blocks stand at its left; an arm's in the middle.
  for (let r = top; r >= 2; r--) place(r, islands[r - 2].x, tops.get(r)! + head(r), terraced(part) ? flows.get(r)!.w + 2 * K.PAD * u(r) : islands[r - 2].w);
  if (terraced(part)) place(1, bandInset, oneTop + head(1), flows.get(1)!.w);
  else place(1, 0, oneTop + head(1), w);
  place(0, K.BAND, floorY + head(0), w - 2 * K.BAND);
  return { w, h: floorY + floorH + K.BAND };
}

function armGutter(ctx: Ctx, match: NodeId) {
  const within = (id: NodeId): boolean => {
    for (let part = ctx.parts.byId.get(id); part; part = ctx.parts.byId.get(part.holder!)) {
      if (part.id === match) return true;
    }
    return false;
  };
  const scrutinee = ctx.parts.byId.get(match)!.sockets.find(s => s.key === 'scrutinee');
  // Leave a lane beside the scrutinee tag where an outside wire enters an arm.
  const captured = scrutinee && ctx.links.some(w => w.to.node !== match && within(w.to.node) && !within(w.from.node));
  return captured ? Math.max(K.ARM_GUTTER, socketTagW(scrutinee, true) / 2 + 34) : K.ARM_GUTTER;
}

const matchSize = (ctx: Ctx, id: NodeId, arms: Size[]): Size => ({
  w: arms.reduce((w, arm) => w + arm.w, 2 * K.ARM_SIDE + Math.max(0, arms.length - 1) * armGutter(ctx, id)),
  h: K.HEAD + K.ARM_FOOT + Math.max(0, ...arms.map(arm => arm.h)),
});

function sizeZone(ctx: Ctx, id: NodeId, w: number, h: number) {
  const b = ctx.p.boxes[id], floor = ctx.p.floors[id];
  if (floor) { floor.w += w - b.w; floor.h += h - b.h; }
  b.w = w; b.h = h;
}

function fillMatch(ctx: Ctx, id: NodeId, size: Size) {
  const arms = ctx.children.get(id) ?? [];
  const needed = matchSize(ctx, id, arms.map(arm => ctx.p.boxes[arm]));
  const own = naturalSize(ctx.parts.byId.get(id)!);
  size.w = Math.max(size.w, needed.w, own.w);
  size.h = Math.max(size.h, needed.h, own.h);
  const extra = (size.w - needed.w) / arms.length;
  let x = K.ARM_SIDE;
  const gutter = armGutter(ctx, id);
  for (const arm of arms) {
    const b = ctx.p.boxes[arm];
    sizeZone(ctx, arm, b.w + extra, size.h - K.HEAD - K.ARM_FOOT);
    Object.assign(b, { x, y: K.HEAD });
    x += b.w + gutter;
  }
}

function arrangeMatch(ctx: Ctx, id: NodeId): Size {
  const arms = ctx.children.get(id) ?? [];
  for (const arm of arms) ctx.p.boxes[arm] = { x: 0, y: K.HEAD, ...arrangePart(ctx, arm) };
  const size = naturalSize(ctx.parts.byId.get(id)!);
  fillMatch(ctx, id, size);
  // In a fresh layout, keep a standalone result producer by its outlet rail.
  for (const arm of arms) {
    const kids = ctx.children.get(arm) ?? [];
    if (kids.length !== 1) continue;
    const [only] = kids;
    if (layerOfPart(ctx, only) !== 0 || ctx.parts.byId.get(only)!.shape !== 'block' ||
      ctx.links.some(w => w.to.node === only) || !ctx.links.some(w => w.from.node === only && w.to.node === arm)) continue;
    const floor = ctx.p.floors[arm];
    const b = ctx.p.boxes[only], e = extent(ctx, only);
    b.y = floor.y + floor.h - K.RESULT - (e.y + e.h - b.y);
  }
  return size;
}

// Lays out a part and its contents; returns its size and leaves its box to the caller.
function arrangePart(ctx: Ctx, id: NodeId): Size {
  const part = ctx.parts.byId.get(id)!;
  if (part.shape === 'zone') return arrangeZone(ctx, id);
  if (part.shape === 'match') return arrangeMatch(ctx, id);
  const size = naturalSize(part), start = ctx.starting?.get(id);
  // An unwired block's provisional labels can be wider than its final ones.
  if (start) size.w = Math.max(size.w, start.box.w);
  return size;
}

// Use spare width in the dependency rows once all zone rails have their
// final sizes. Keep the route into the result first, then work back upstream.
function alignZone(ctx: Ctx, zone: NodeId, wires: readonly Wire[], uses: ReadonlyMap<NodeId, number>) {
  const part = ctx.parts.byId.get(zone)!;
  const kids = (ctx.children.get(zone) ?? []).filter(id => ctx.p.boxes[id]);
  const bounds = new Map(kids.map(id => [id, extent(ctx, id)]));
  const ports = zonePortTags(ctx, part);
  // Leave the straight lane from a type inlet to the floor open when that
  // inlet also branches into a statement block.
  const floorTypes = new Set(ctx.links.filter(w => w.from.node === zone && w.to.node === zone &&
    (w.to.port.kind === 'type' || w.to.port.kind === 'resultType')).map(w => portKey(w.from.port)));
  const result = part.sockets.find(s => s.key === 'result' && !s.capped);
  const goal = result && tagAnchor(resultPill(part, ctx.p.floors[zone], result, ctx), 'top', isBoxed(result, resultTyped(part)));
  const settled = new Set<NodeId>();
  const lanes: Rect[] = [];
  const inlets = new Map<NodeId, ReturnType<typeof topTagLayout>>();
  // In holder coordinates, but keep the part's x out so an earlier edge can shift it.
  const anchor = (at: Pt, u: number, y = 0) => ({ x: at.x * u, y: y + at.y * u, u });
  // Behind an opening, the supplied parts' pipes line up first, since the
  // player sees them before the rest arrive.
  const supplied = ({ a }: { a?: NodeId }) => a !== undefined && ctx.starting?.has(a) ? 1 : 0;
  const edges = wires.flatMap(({ from, to }) => {
    const a = from.port.kind === 'out' ? from.node : undefined;
    const b = to.port.kind !== 'result' && to.node !== zone ? to.node : undefined;
    if (a === b) return [];
    let start: ReturnType<typeof anchor>, end = goal && anchor(goal, 1), into: Rect | undefined;
    if (to.node === zone && to.port.kind === 'type') {
      const port = to.port.port, tag = ports.find(t => t.boxed && t.o.outlet?.kind === 'port' && t.o.outlet.port === port);
      if (!tag) return [];
      const box = tagBox(tag.pill, tag.u);
      end = { x: box.x + box.w / 2, y: box.y + box.h / 2, u: tag.u };
      into = tag.pill;
    }
    if (a !== undefined) {
      const box = ctx.p.boxes[a];
      if (!box) return [];
      const out = outletPill(ctx.parts.byId.get(a)!, box.w, box.h);
      if (out?.side !== 'bottom') return [];
      start = anchor(tagAnchor(out.rect, 'bottom', out.boxed), factor(ctx, a), box.y);
    } else {
      const tag = ports.find(t => t.o.key === portKey(from.port));
      // A part that already stands in that lane leaves nothing to keep open.
      const open = () => ![...bounds.values()].some(e => e.y > tag!.at.y && e.x < tag!.at.x && tag!.at.x < e.x + e.w);
      if (!tag || (tag.o.layer > 0 && floorTypes.has(tag.o.key) && open())) return [];
      start = { ...tag.at, u: tag.u };
    }
    if (b !== undefined) {
      const box = ctx.p.boxes[b];
      if (!box) return [];
      if (!inlets.has(b)) inlets.set(b, topTagLayout(ctx, ctx.parts.byId.get(b)!, box.w));
      const tag = inlets.get(b)!.find(t => !t.s.capped && t.s.key === portKey(to.port));
      end = tag && anchor(tag.at, factor(ctx, b), box.y);
    }
    return end && end.y > start.y ? [{ a, b, start, end, into }] : [];
  }).sort((a, b) => b.end.y - a.end.y || supplied(b) - supplied(a));
  // The parts that move, with their new outlines, for `id` to take `next`. A
  // neighbor in its row that is not yet settled moves along by the same step
  // when only it is in the way, as long as its own pipes are left straight
  // or stepping clearly.
  const shifts = (id: NodeId, next: Rect, push = new Map<NodeId, Rect>()): Map<NodeId, Rect> | undefined => {
    if (settled.has(id) || ctx.p.moved[id]) return;
    const old = bounds.get(id)!, dx = next.x - old.x;
    const r = layerOfPart(ctx, id), u = regionUnit(ctx, zone, r), area = layerRect(ctx, zone, r)!;
    // A straight wire may take half the margin.
    const pad = K.PAD / 2 * u;
    if (next.x < area.x + pad || next.x + next.w > area.x + area.w - pad) return;
    push.set(id, next);
    if (push.size > 1 && !keepsSteps(id, dx, u)) return;
    const spaced = grown(next, K.GAPX * u / 2, 0);
    // Don't pack or reorder neighbors to make an alignment fit.
    for (const [other, e] of bounds) {
      if (push.has(other) || next.y >= e.y + e.h || e.y >= next.y + next.h) continue;
      if ((old.x < e.x) !== (next.x < e.x)) return;
      if (!overlaps(spaced, e)) continue;
      if (Math.sign(e.x - old.x) !== Math.sign(dx)) return;
      // It goes at least as far, and as far as its own pipe needs if that is further.
      const own = offsets(other).filter(d => Math.sign(d) === Math.sign(dx) && Math.abs(d) > Math.abs(dx));
      if (![...own, dx].some(by => {
        const trial = new Map(push);
        if (!shifts(other, { ...e, x: e.x + by }, trial)) return false;
        for (const [k, r] of trial) push.set(k, r);
        return true;
      })) return;
    }
    // A blueprint's column stays its own, above and below it.
    for (const [other, e] of bounds) {
      if (other === id || !besideBuilds(ctx, other, kids)) continue;
      if ((next.x < e.x + e.w && e.x < next.x + next.w) || (old.x < e.x) !== (next.x < e.x)) return;
    }
    return lanes.some(lane => overlaps(next, lane)) ? undefined : push;
  };
  // How far a part would move to line up each of its pipes.
  const offsets = (id: NodeId) => edges.flatMap(({ a, b, start, end }) => {
    if (a !== id && b !== id) return [];
    const d = (b === undefined ? 0 : ctx.p.boxes[b].x) + end.x - (a === undefined ? 0 : ctx.p.boxes[a].x) - start.x;
    return [a === id ? d : -d];
  });
  // Whether a pushed part's pipes stay straight, or step at least as clearly as before.
  const keepsSteps = (id: NodeId, dx: number, u: number) => edges.every(({ a, b, start, end }) => {
    if (a !== id && b !== id) return true;
    const x = (a === undefined ? 0 : ctx.p.boxes[a].x) + start.x, dest = (b === undefined ? 0 : ctx.p.boxes[b].x) + end.x;
    const before = Math.abs(dest - x), after = Math.abs(dest - x + (b === id ? dx : -dx));
    return after <= STRAIGHT || (before > STRAIGHT && (after > KINK_REACH * u || after >= before));
  });
  for (const { a, b, start, end, into } of edges) {
    const x = (a === undefined ? 0 : ctx.p.boxes[a].x) + start.x;
    const dest = (b === undefined ? 0 : ctx.p.boxes[b].x) + end.x;
    const clearance = 8 * Math.max(start.u, end.u);
    const straighten = (at: number, id?: NodeId, offset = 0) => {
      const lane = { x: at - clearance, y: start.y, w: 2 * clearance, h: end.y - start.y };
      if (ports.some(p => p.pill !== into && overlaps(lane, p.pill))) return false;
      for (const [other, e] of bounds) if (other !== a && other !== b && overlaps(lane, e)) return false;
      if (id !== undefined) {
        const box = ctx.p.boxes[id], e = bounds.get(id)!, x = at - offset;
        const moves = shifts(id, { ...e, x: x + (e.x - box.x) });
        if (!moves) return false;
        for (const [k, r] of moves) {
          ctx.p.boxes[k].x += r.x - bounds.get(k)!.x;
          bounds.set(k, r);
        }
      }
      if (a !== undefined) settled.add(a);
      if (b !== undefined) settled.add(b);
      lanes.push(lane);
      return true;
    };
    if (Math.abs(dest - x) < 1e-6) straighten(dest);
    else if (!(a !== undefined && uses.get(a) === 1 && straighten(dest, a, start.x)) && b !== undefined) straighten(x, b, end.x);
  }
}

// Blocks of one size in a row that take nothing, such as types, swap places so
// that they stand in the order of the sockets they feed and no two wires cross.
function orderLeaves(ctx: Ctx, wires: readonly Wire[], uses: ReadonlyMap<NodeId, number>) {
  const fed = new Set([...ctx.links].map(w => w.to.node));
  const rows = new Map<string, { id: NodeId; x: number; socket: number }[]>();
  for (const { from, to } of wires) {
    const box = ctx.p.boxes[from.node], next = ctx.p.boxes[to.node];
    if (!box || !next || ctx.parts.byId.get(from.node)!.shape !== 'block' || fed.has(from.node) || uses.get(from.node) !== 1
      || ctx.p.moved[from.node] || ctx.parts.byId.get(from.node)!.holder !== ctx.parts.byId.get(to.node)?.holder) continue;
    const row = `${ctx.parts.byId.get(from.node)!.holder} ${box.y} ${box.w}`;
    const socket = ctx.parts.byId.get(to.node)!.sockets.findIndex(q => q.key === portKey(to.port));
    rows.set(row, [...rows.get(row) ?? [], { id: from.node, x: next.x, socket }]);
  }
  for (const row of rows.values()) {
    const places = row.map(r => ctx.p.boxes[r.id].x).sort((a, b) => a - b);
    row.sort((a, b) => a.x - b.x || a.socket - b.socket).forEach((r, i) => { ctx.p.boxes[r.id].x = places[i]; });
  }
}

// A flat floor has no nested rails constraining its placement. Keep its
// dependency rows together and share spare space between the two wire runs.
function balanceOpeningFloor(ctx: Ctx, root: NodeId, reference?: Machine) {
  const floor = ctx.p.floors[root];
  const kids = (ctx.children.get(root) ?? []).filter(id => layerOfPart(ctx, id) === 0);
  if (kids.some(id => ctx.parts.byId.get(id)!.shape === 'zone')) return;
  const ports = portLayers(ctx, root).get(0) ?? [];
  if (ports.length) {
    const keys = ports.map(p => p.key);
    // A level's tags keep the order the statement declares, whatever the
    // wiring, as the example picker lists them. A scene's board lines them up
    // with what uses them.
    const order = !ctx.scene ? keys : floorInputOrder(root, keys, { nodes: [...ctx.parts.byId.values()].map(p => p.node), wires: [...ctx.links] },
      kids.toSorted((a, b) => ctx.p.boxes[a].x - ctx.p.boxes[b].x), reference, key => ports.find(p => p.key === key)!.type ?? key);
    ctx.p.floorInputs = { order, width: ctx.p.floors[root].w };
  }
  // A Match only takes the order: its arms hold their own rows.
  if (kids.some(id => ctx.parts.byId.get(id)!.shape === 'match')) return;
  // A planned floor already balances the full set of rows, including gaps.
  if (!reference && kids.length && !kids.some(k => ctx.starting && !ctx.starting.has(k))) {
    const bottom = Math.max(...kids.map(id => { const e = extent(ctx, id); return e.y + e.h; }));
    const dy = Math.max(0, floor.y + floor.h - K.RESULT - bottom) / 2;
    for (const id of kids) ctx.p.boxes[id].y += dy;
  }
  return true;
}

// Neighboring statement blocks that feed distinct floor tags take the tags'
// order. Repack just their occupied row, leaving other columns alone.
function orderFloorTypes(ctx: Ctx, root: NodeId) {
  const part = ctx.parts.byId.get(root)!;
  const tags = new Map(zonePortTags(ctx, part).filter(t => t.o.layer === 0 && t.boxed).map(t => [t.o.outlet?.kind === 'port' ? t.o.outlet.port : '', t.at.x]));
  const rows = Map.groupBy((ctx.children.get(root) ?? []).filter(id => layerOfPart(ctx, id) > 0), id => ctx.p.boxes[id].y);
  const uses = Map.groupBy(ctx.links, w => w.from.node);
  const target = (id: NodeId) => {
    const edges = uses.get(id);
    if (edges?.length !== 1 || ctx.parts.byId.get(id)!.shape !== 'block') return;
    const [{ from, to }] = edges;
    if (from.port.kind === 'out' && to.node === root && to.port.kind === 'type') return tags.get(to.port.port);
  };
  for (const row of rows.values()) {
    const items = row.map(id => ({ id, box: extent(ctx, id), target: target(id) })).sort((a, b) => a.box.x - b.box.x);
    for (let i = 0; i < items.length;) {
      if (items[i].target === undefined) { i++; continue; }
      let j = i + 1;
      while (j < items.length && items[j].target !== undefined) j++;
      const run = items.slice(i, j);
      let x = run[0].box.x;
      const gaps = run.map(({ box }, k) => k + 1 < run.length ? run[k + 1].box.x - box.x - box.w : 0);
      if (gaps.every(gap => gap >= 0)) run.sort((a, b) => a.target! - b.target!).forEach(({ id, box }, k) => {
        ctx.p.boxes[id].x += x - box.x;
        x += box.w + gaps[k];
      });
      i = j;
    }
  }
}

// A floor input feeding Build's side must drop to the left of the function
// plug. Set the limit after aligning the boxes so the goal stays straight.
function clearFunctionApproaches(ctx: Ctx, root: NodeId, wires: readonly Wire[]) {
  const opening = ctx.p.floorInputs;
  if (!opening) return;
  const tags = zonePortTags(ctx, ctx.parts.byId.get(root)!);
  const floor = ctx.p.floors[root];
  const approaches: Record<string, number> = {};
  for (const { from, to } of wires) {
    if (from.node !== root || from.port.kind !== 'port' || to.port.kind !== 'fn' || layerOfPart(ctx, to.node) !== 0) continue;
    const key = portKey(from.port);
    const tag = tags.find(t => t.o.key === key && t.o.layer === 0);
    if (!tag) continue;
    const box = ctx.p.boxes[to.node];
    const fn = fnPlug(ctx.parts.byId.get(to.node)!, box.h);
    if (!fn) continue;
    const limit = box.x + fn.x - K.FN_APPROACH;
    if (tag.at.x > limit) approaches[key] = Math.min(approaches[key] ?? Infinity, limit - floor.x);
  }
  if (Object.keys(approaches).length) opening.approaches = approaches;
}

// Beside blueprints, an input that feeds Builds stands over the first socket
// it feeds, the leftmost, so that its pipe drops straight.
function standOverBuilds(ctx: Ctx, root: NodeId) {
  const kids = (ctx.children.get(root) ?? []).filter(id => layerOfPart(ctx, id) === 0);
  if (!kids.some(id => besideBuilds(ctx, id, kids))) return;
  const floor = ctx.p.floors[root];
  const beyond: Record<string, number> = {};
  for (const { o, at } of zonePortTags(ctx, ctx.parts.byId.get(root)!)) {
    if (o.layer !== 0) continue;
    const xs = ctx.links.flatMap(w => {
      if (w.from.node !== root || portKey(w.from.port) !== o.key || !kids.includes(w.to.node)) return [];
      const box = ctx.p.boxes[w.to.node], socket = topTagLayout(ctx, ctx.parts.byId.get(w.to.node)!, box.w).find(q => q.s.key === portKey(w.to.port));
      return socket ? [box.x + socket.at.x * factor(ctx, w.to.node)] : [];
    });
    const x = Math.min(...xs);
    if (xs.length && x > at.x) beyond[o.key] = x - floor.x;
  }
  if (!Object.keys(beyond).length) return;
  const order = (portLayers(ctx, root).get(0) ?? []).map(p => p.key);
  Object.assign((ctx.p.floorInputs ??= { order, width: floor.w }).beyond ??= {}, beyond);
}

// A floor input used only inside a zone or Match standing on the floor takes a
// place beside it, so that its wire drops past the header and turns in once.
function flankHolders(ctx: Ctx, root: NodeId, board: Pick<Machine, 'nodes' | 'wires'>, widen = false) {
  const holders = (ctx.children.get(root) ?? []).filter(id => ctx.parts.byId.get(id)!.shape !== 'block' && layerOfPart(ctx, id) === 0);
  if (holders.length !== 1) return;
  let span = extent(ctx, holders[0]);
  const floor = ctx.p.floors[root];
  const nodes = new Map(board.nodes.map(n => [n.id, n]));
  const direct = new Set<string>(), nested = new Set<string>();
  for (const { from, to } of board.wires) {
    if (from.node !== root || from.port.kind !== 'port' || to.port.kind === 'type' || to.port.kind === 'resultType') continue;
    const n = nodes.get(to.node);
    const inner = to.node !== root && (to.port.kind === 'result' || !!n && 'zone' in n && n.zone !== root);
    (inner ? nested : direct).add(portKey(from.port));
  }
  const tags = zonePortTags(ctx, ctx.parts.byId.get(root)!);
  // Tags keep their order, so one that comes before every input the holder
  // takes directly stands on its left and one after them on its right.
  const first = tags.findIndex(t => t.o.layer === 0 && direct.has(t.o.key));
  const last = tags.findLastIndex(t => t.o.layer === 0 && direct.has(t.o.key));
  const side = (i: number, at: Pt) => first < 0 ? at.x < span.x + span.w / 2 + 1 : i < first ? true : i > last ? false : at.x < span.x + span.w / 2 + 1;
  // The side its pipes reach, from the middle of the holder: a tag forced to
  // the far side by the order would only lengthen them.
  const middle = (id: NodeId) => { let x = 0; for (let n = ctx.parts.byId.get(id); n && n.id !== root; n = ctx.parts.byId.get(n.holder!)) x += ctx.p.boxes[n.id]?.x ?? 0; return x; };
  const toward = (key: string) => {
    const xs = board.wires.filter(w => w.from.node === root && portKey(w.from.port) === key).map(w => middle(w.to.node));
    return xs.length ? Math.min(...xs) < span.x + span.w / 2 : undefined;
  };
  const flanking = tags.flatMap((t, i) => {
    if (t.o.layer !== 0 || !nested.has(t.o.key) || direct.has(t.o.key)) return [];
    // A tag whose type box a drawn pipe feeds from above keeps the column that
    // pipe lines up with. A type folded into the tag draws no pipe.
    const port = t.o.outlet;
    if (port?.kind === 'port' && ctx.links.some(w => w.to.node === root && w.to.port.kind === 'type' && w.to.port.port === port.port && ctx.parts.byId.has(w.from.node))) return [];
    const left = side(i, t.at);
    return widen && toward(t.o.key) !== left ? [] : [{ ...t, left }];
  });
  // Where each tag's pipe drops, as far from the holder's edge as its tag and
  // the tags between need. A tag's port sits `inside` its left end.
  const reach = new Map<string, number>();
  const inside = (t: { at: Pt; pill: Rect }) => t.at.x - t.pill.x, beyond = (t: { at: Pt; pill: Rect }) => t.pill.x + t.pill.w - t.at.x;
  let out = FLANK;
  for (const [i, t] of flanking.filter(f => !f.left).entries()) {
    reach.set(t.o.key, out);
    out += beyond(t) + 12 + (flanking.filter(f => !f.left)[i + 1] ? inside(flanking.filter(f => !f.left)[i + 1]) : 0);
  }
  let near = FLANK;
  for (const [i, t] of flanking.filter(f => f.left).reverse().entries()) {
    reach.set(t.o.key, near);
    const next = flanking.filter(f => f.left).reverse()[i + 1];
    near += inside(t) + 12 + (next ? beyond(next) : 0);
  }
  for (const { o, at, pill, left } of flanking) {
    const dock = { reach: reach.get(o.key)! };
    const px = left ? at.x - pill.x : pill.x + pill.w - at.x;
    // An opening makes room beside the holder for its tags, so a pipe does not
    // have to wind round the holder's other pipes. Elsewhere a tag with no room
    // beside the holder stays where it is.
    if (widen) {
      const lack = left ? floor.x + K.TAG_MARGIN + px - (span.x - dock.reach) : span.x + span.w + dock.reach + px + K.TAG_MARGIN - floor.x - floor.w;
      // Both sides grow, so the centred result stays under the holder's output.
      if (lack > 0) {
        widenLeft(ctx, root, lack);
        floor.w += lack; ctx.p.boxes[root].w += lack; for (const r of ctx.p.islands[root] ?? []) r.w += lack;
        span = extent(ctx, holders[0]);
      }
    }
    const x = left ? span.x - dock.reach : span.x + span.w + dock.reach;
    const placed = x + pill.x - at.x;
    if (placed < floor.x + K.TAG_MARGIN || placed + pill.w > floor.x + floor.w - K.TAG_MARGIN) continue;
    const opening = ctx.p.floorInputs ??= { order: (portLayers(ctx, root).get(0) ?? []).map(p => p.key), width: floor.w };
    const limits = left ? opening.approaches ??= {} : opening.beyond ??= {};
    limits[o.key] = x - floor.x;
  }
  // Feed a plain zone's top port straight from the floor rail when possible,
  // rather than folding that pipe back through the other floor inputs.
  const holder = ctx.parts.byId.get(holders[0])!;
  if (!bordered(holder)) return;
  const inlets = zonePortTags(ctx, holder);
  for (const [i, tag] of tags.entries()) {
    if (tag.o.layer !== 0) continue;
    const uses = board.wires.filter(w => w.from.node === root && portKey(w.from.port) === tag.o.key
      && w.to.port.kind !== 'type' && w.to.port.kind !== 'resultType');
    const to = uses[0]?.to;
    if (uses.length !== 1 || to?.node !== holder.id || to.port.kind !== 'gap') continue;
    const key = portKey({ kind: 'port', port: to.port.port });
    const inlet = inlets.find(t => t.o.key === key && t.pill.y < 0);
    if (!inlet) continue;
    const x = ctx.p.boxes[holder.id].x + inlet.at.x;
    if (x >= tag.at.x) continue;
    const need = tags.slice(0, i).filter(t => t.o.layer === 0).reduce((w, t) => w + t.pill.w + 12, 0);
    if (tag.pill.x + x - tag.at.x < floor.x + K.TAG_MARGIN + need) continue;
    const opening = ctx.p.floorInputs ??= { order: tags.filter(t => t.o.layer === 0).map(t => t.o.key), width: floor.w };
    (opening.approaches ??= {})[tag.o.key] = x - floor.x;
  }
}
const FLANK = 18;

// Align an opening's whole tag, not the dot on it. Keep the existing order
// and keep columns already aligned by this pass. Live edits do not run it.
function alignFloorInputs(ctx: Ctx, root: NodeId) {
  const part = ctx.parts.byId.get(root)!, floor = ctx.p.floors[root];
  const tags = () => zonePortTags(ctx, part).filter(t => t.o.layer === part.layer);
  const groups = Map.groupBy(ctx.links.filter(w => w.from.node === root && w.from.port.kind === 'port'
    && w.to.port.kind !== 'type' && w.to.port.kind !== 'resultType'), w => portKey(w.from.port));
  const keep = new Map<string, number>();
  const kids = (ctx.children.get(root) ?? []).filter(id => layerOfPart(ctx, id) === 0);
  // A single Apply in a scene keeps the rail's equal slots across type changes.
  if (ctx.scene && kids.length === 1 && ctx.parts.byId.get(kids[0])?.kind === 'build') return;
  const bounds = kids.map(id => ({ id, e: extent(ctx, id) }));
  const lateral = (key: string) => groups.get(key)?.length === 1 && groups.get(key)![0].to.port.kind === 'fn';
  for (const key of tags().map(t => t.o.key).sort((a, b) => Number(lateral(b)) - Number(lateral(a)))) {
    const tag = tags().find(t => t.o.key === key)!;
    const uses = groups.get(key);
    if (!uses?.length) continue;
    const candidates = uses.flatMap(({ to }) => {
      const target = ctx.parts.byId.get(to.node)!;
      if (target === part && to.port.kind === 'result') {
        const result = target.sockets.find(s => s.key === 'result')!;
        return [tagAnchor(resultPill(part, floor, result, ctx), 'top', isBoxed(result, resultTyped(part)))];
      }
      if (!kids.includes(to.node) || to.port.kind === 'gap') return [];
      const box = ctx.p.boxes[to.node];
      if (to.port.kind === 'fn') {
        if (uses.length !== 1) return [];
        const fn = fnPlug(target, box.h);
        if (!fn) return [];
        const x = box.x + fn.x, y = box.y + fn.y;
        return [{ x: Math.min(tag.at.x, x - K.FN_APPROACH), y }, { x: x - JOG, y }, { x: x - 12, y }];
      }
      const inlet = topTagLayout(ctx, target, box.w).find(s => !s.s.capped && s.s.key === portKey(to.port));
      return inlet ? [{ x: box.x + inlet.at.x, y: box.y + inlet.at.y, id: to.node }] : [];
    });
    for (const at of candidates.sort((a, b) => Math.abs(a.x - tag.at.x) - Math.abs(b.x - tag.at.x))) {
      // The pipe ends on its target, whose own outline, with the tags that rise above it, is no obstacle.
      const lane = { x: at.x - 6, y: tag.at.y, w: 12, h: at.y - tag.at.y - 0.01 };
      if (at.y <= tag.at.y || bounds.some(({ id, e }) => id !== (at as { id?: NodeId }).id && overlaps(e, lane))) continue;
      // Past the target's own tags, a tag whose type a block on the floor builds keeps its column: that pipe lines up with its type box.
      const port = tag.o.outlet;
      if (port?.kind === 'port' && bounds.some(({ e }) => overlaps(e, lane)) && ctx.links.some(w => w.to.node === root && w.to.port.kind === 'type' && ctx.parts.byId.get(w.from.node)?.holder === root && w.to.port.port === port.port)) continue;
      const old = ctx.p.floorInputs;
      ctx.p.floorInputs = { ...(old ?? { width: floor.w, order: tags().map(t => t.o.key) }), columns: { ...old?.columns, [key]: at.x - floor.x } };
      const positions = tags();
      if (positions.at(-1)!.pill.x + positions.at(-1)!.pill.w <= floor.x + floor.w - K.TAG_MARGIN + 1e-6
        && positions.every(t => Math.abs((t.o.key === key ? at.x : keep.get(t.o.key) ?? t.at.x) - t.at.x) < 1e-6)) {
        keep.set(key, at.x);
        break;
      }
      ctx.p.floorInputs = old;
    }
  }
}

// The width of each layer above a zone's floor, from layer 1 up: what stands on
// it or higher, and no more than the zone.
export function stepWidths(ctx: Ctx, zone: NodeId): number[] {
  const part = ctx.parts.byId.get(zone)!, box = ctx.p.boxes[zone];
  if (!terraced(part) || !banded(ctx, zone)) return [];
  const top = (ctx.p.islands[zone]?.length ?? 0) + 1;
  const ports = zonePortTags(ctx, part);
  const widths: number[] = [];
  let w = titleRail(part);
  for (let r = top; r >= 1; r--) {
    const u = regionUnit(ctx, zone, r);
    const tags = ports.filter(t => rel(ctx.parts, zone, t.o.layer) === r);
    const kids = (ctx.children.get(zone) ?? []).filter(id => ctx.p.boxes[id] && layerOfPart(ctx, id) === r);
    for (const t of tags) w = Math.max(w, t.pill.x + t.pill.w + K.PAD * u + (r === top ? addPortSpace(part) : 0));
    for (const id of kids) {
      const e = extent(ctx, id);
      w = Math.max(w, e.x + e.w + K.PAD * u);
    }
    // An empty step reserved for a missing type still needs a landing area.
    if (!tags.length && !kids.length && r >= 2) w = Math.max(w, ctx.p.islands[zone][r - 2].w);
    // A step too slight to read as one is none.
    w = w > box.w - K.BAND ? box.w : w;
    widths[r - 1] = w;
  }
  return widths;
}

// Brings floors and islands to the terraced shape.
function terrace(ctx: Ctx) {
  for (const id of ctx.parts.order) {
    const part = ctx.parts.byId.get(id)!, floor = ctx.p.floors[id], box = ctx.p.boxes[id];
    if (!box || !terraced(part) || !banded(ctx, id)) continue;
    Object.assign(floor, { x: K.BAND, w: box.w - 2 * K.BAND, h: box.h - floor.y - K.BAND });
    const widths = stepWidths(ctx, id);
    ctx.p.islands[id]?.forEach((isl, i) => Object.assign(isl, { x: 0, w: widths[i + 1] }));
  }
}

// Use the finished layout for the supplied parts only. A hole can stand
// for a whole nested board. Its size must reach the outer floor through
// each intervening Match arm, zone and layer before we hide its contents.
function reserveSolution(ctx: Ctx, root: NodeId, { solution, supplied }: LevelPlan) {
  const starting = new Map<NodeId, StartingSize>();
  for (const [key, { id }] of supplied) {
    const box = ctx.p.boxes[id], floor = ctx.p.floors[id];
    if (box) starting.set(key, { box, floor, head: floor ? headOf(ctx, id, 0) : 0 });
  }
  arrange({ ...solution, starting }, root, true);
  for (const [key, { id }] of supplied) {
    if (!ctx.p.boxes[id] || !solution.p.boxes[key]) continue;
    ctx.p.boxes[id] = solution.p.boxes[key];
    if (solution.p.floors[key]) ctx.p.floors[id] = solution.p.floors[key];
    if (solution.p.islands[key]) ctx.p.islands[id] = solution.p.islands[key];
  }
  // Keep the solution's gaps clear when aligning the remaining pipes.
  // Re-align only layers with no missing parts, using the starter's labels.
  const planned = new Set<NodeId>();
  for (const [key, { id }] of supplied) {
    if (!ctx.p.floors[id]) continue;
    const work = solution.children.get(key) ?? [];
    const missing = new Set(work.filter(k => !supplied.has(k)).map(k => layerOfPart(solution, k)));
    for (const k of ctx.children.get(id) ?? []) if (missing.has(layerOfPart(ctx, k))) planned.add(k);
    // An input may rise after wiring. Reserve its future outline in the
    // parent, but don't show an empty step unless there's work to put there.
    dropLayers(ctx, id, Math.max(neededLayers(ctx, id), ...missing));
  }
  return planned;
}

export function arrange(ctx: Ctx, root: NodeId, opening?: true | LevelPlan) {
  ctx.p.boxes = {}; ctx.p.floors = {}; ctx.p.islands = {};
  // A scene's small pictures keep to their own floor.
  ctx.room = !ctx.floor;
  const s = arrangePart(ctx, root);
  delete ctx.room;
  ctx.p.boxes[root] = { x: 0, y: 0, ...s };
  const plan = opening === true ? undefined : opening;
  const planned = plan && reserveSolution(ctx, root, plan);
  const simple = opening && balanceOpeningFloor(ctx, root, plan?.reference);
  if (opening) orderFloorTypes(ctx, root);
  const wires = new Map<NodeId, Wire[]>(), uses = new Map<NodeId, number>();
  for (const w of ctx.links) {
    if (!ctx.parts.wires.has(w.id)) continue;
    if (w.from.port.kind === 'out') uses.set(w.from.node, (uses.get(w.from.node) ?? 0) + 1);
    const from = ctx.parts.byId.get(w.from.node), to = ctx.parts.byId.get(w.to.node);
    if (!from || !to) continue;
    if (w.from.port.kind === 'out' && planned?.has(from.id) || w.to.port.kind !== 'result' && planned?.has(to.id)) continue;
    const zone = w.from.port.kind === 'port' ? from.id : from.holder;
    // A type built in a zone may drop into the type box of the zone's own tag.
    const target = w.to.port.kind === 'result' || (w.to.port.kind === 'type' && w.from.port.kind === 'out' && to.id === zone) ? to.id : to.holder;
    if (zone === undefined || zone !== target || !ctx.p.floors[zone]) continue;
    if (!wires.has(zone)) wires.set(zone, []);
    wires.get(zone)!.push(w);
  }
  for (const [zone, links] of wires) alignZone(ctx, zone, links, uses);
  for (const links of wires.values()) orderLeaves(ctx, links, uses);
  const floorWires = wires.get(root);
  if (simple && floorWires) clearFunctionApproaches(ctx, root, floorWires);
  if (opening) flankHolders(ctx, root, plan?.reference ?? { nodes: [...ctx.parts.byId.values()].map(p => p.node), wires: [...ctx.links] }, true);
  if (opening) {
    standOverBuilds(ctx, root);
    alignFloorInputs(ctx, root);
  }
  widenForTags(ctx, root);
  terrace(ctx);
  // Earlier passes align what they can; zones that grew since moved the tags
  // and docks some of those pipes end on.
  straightenPipes(ctx, id => !ctx.p.moved[id]);
}

// Tags moved along a floor, to drop their pipes clear, can pass its end: widen
// the zone until its frame holds them all.
function widenForTags(ctx: Ctx, zone: NodeId) {
  const floor = ctx.p.floors[zone];
  const right = Math.max(0, ...zonePortTags(ctx, ctx.parts.byId.get(zone)!).filter(t => t.o.layer === 0).map(t => t.pill.x + t.pill.w));
  const spill = right + K.TAG_MARGIN - floor.x - floor.w;
  if (spill <= 0) return;
  floor.w += spill;
  ctx.p.boxes[zone].w += spill;
}

// What a part occupies, relative to its holder: its box and its tags outside it.
// `b` is in the holder's coordinates.
export function extent(ctx: Ctx, id: NodeId, b: Rect = held(ctx, id)): Rect {
  const part = ctx.parts.byId.get(id)!, u = factor(ctx, id);
  const w = b.w / u, h = b.h / u;
  const sheet = sheetOf(part, w, h);
  const fn = fnPlug(part, h);
  const pills = [outletPill(part, w, h)?.rect, fn && functionPort(0, h, 'left')].filter((r): r is Rect => !!r);
  const y0 = sheet ? sheet.y : -headroom(part);
  const y1 = Math.max(sheet ? sheet.y + sheet.h : h, ...pills.map(r => r.y + r.h));
  // The tags on a zone's borders reach half their height past them.
  const over = !sheet && bordered(part) ? K.PILL / 2 : 0;
  const top = part.outlets.some(o => o.outlet?.kind === 'port') ? Math.min(y0, -over) : y0;
  const bottom = part.sockets.some(s => s.key === 'result') ? Math.max(y1, h + over) : y1;
  const x0 = Math.min(sheet?.x ?? 0, ...pills.map(r => r.x)), x1 = Math.max(sheet ? sheet.x + sheet.w : w, ...pills.map(r => r.x + r.w));
  return { x: b.x + x0 * u, y: b.y + top * u, w: (x1 - x0) * u, h: (bottom - top) * u };
}
// Keep the room beside tags available without allowing another block through
// them.
function placementShapes(ctx: Ctx, id: NodeId, b: Rect): Rect[] {
  const part = ctx.parts.byId.get(id)!;
  const f = factor(ctx, id), box = held(ctx, id, b), tags = headroom(part) * f;
  const sheet = sheetOf(part, b.w, b.h);
  const shapes = [sheet ? { x: box.x + sheet.x * f, y: box.y + sheet.y * f, ...scaled(sheet, f) } : box];
  if (!sheet && tags) shapes.push({ x: box.x, y: box.y - tags, w: box.w, h: tags });
  const fn = fnPlug(part, b.h) && functionPort(0, b.h, 'left');
  const out = outletPill(part, b.w, b.h)?.rect;
  for (const tag of [fn, out]) if (tag) shapes.push({ x: box.x + tag.x * f, y: box.y + tag.y * f, ...scaled(tag, f) });
  return shapes;
}

// The free regions where a part on layer r of a zone may stand, and what is in the way.
function region(ctx: Ctx, zone: NodeId, r: number, skip: NodeId | ReadonlySet<NodeId>): { area: Rect; blocked: Rect[] } {
  const part = ctx.parts.byId.get(zone)!;
  const box = ctx.p.boxes[zone];
  const blocked: Rect[] = [];
  const skipped = (id: NodeId) => typeof skip === 'string' ? id === skip : skip.has(id);
  for (const id of ctx.children.get(zone) ?? []) {
    if (!skipped(id) && ctx.p.boxes[id]) blocked.push(...placementShapes(ctx, id, ctx.p.boxes[id]));
  }
  if (part.shape !== 'zone') return { area: { x: 10, y: K.HEAD, w: box.w - 20, h: box.h - K.HEAD - 10 }, blocked };
  const area = clone(layerRect(ctx, zone, r) ?? ctx.p.floors[zone]);
  const t = regionTop(ctx, zone, r) + headOf(ctx, zone, r) - (portLayers(ctx, zone).has(r) ? 0 : 6 * regionUnit(ctx, zone, r));
  area.h -= t - area.y; area.y = t;
  if (r === 0) area.h -= K.RESULT;
  if (r >= 1) blocked.push(grown(ctx.p.floors[zone], 4, 4));
  const above = ctx.p.islands[zone]?.[r - 1];
  if (above) blocked.push(grown(above, 4, 4));
  return { area, blocked };
}

export function landingRegion(ctx: Ctx, zone: NodeId, r: number) {
  const layer = layerRect(ctx, zone, r);
  if (!layer) return;
  const y = Math.max(layer.y, regionTop(ctx, zone, r));
  const area = { ...layer, y, h: layer.y + layer.h - y };
  const covers = r > 0 ? [ctx.p.floors[zone], ...(ctx.p.islands[zone] ?? []).slice(r - 1)] : [];
  return { area, covers };
}

export function prepareLandingPart(trial: Ctx, id: NodeId) {
  const size = trial.p.boxes[id] ?? arrangePart(trial, id);
  trial.p.boxes[id] = { x: 0, y: 0, w: size.w, h: size.h };
}

export function setLandingBox(ctx: Ctx, id: NodeId, box: Rect) {
  const b = ctx.p.boxes[id];
  if (b.w !== box.w || b.h !== box.h) resizePart(ctx, id, box);
  Object.assign(b, { x: box.x, y: box.y });
}

// Where the parts of layer r stand: the region inside the margins kept for
// tags and wires.
function standingRoom(ctx: Ctx, zone: NodeId, r: number, { area }: { area: Rect } = region(ctx, zone, r, zone)): Rect {
  return { x: area.x + SIDE, y: area.y, w: Math.max(0, area.w - 2 * SIDE), h: Math.max(0, area.h) };
}
const SIDE = 22; // the same margin at either side

// In corner coordinates the obstacles are open rectangles. The nearest
// feasible point has each coordinate on the pointer, a wall or an obstacle edge.
function nearestFit(blocked: Rect[], lo: Pt, hi: Pt, near: Pt): Pt | undefined {
  if (hi.x < lo.x || hi.y < lo.y) return;
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const x = clamp(near.x, lo.x, hi.x), y = clamp(near.y, lo.y, hi.y);
  const fits = (x: number, y: number) => !blocked.some(b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
  if (fits(x, y)) return { x, y };
  const xs = new Set([x, lo.x, hi.x]), ys = new Set([y, lo.y, hi.y]);
  for (const b of blocked) {
    if (b.x > hi.x || b.x + b.w < lo.x || b.y > hi.y || b.y + b.h < lo.y) continue;
    for (const u of [b.x, b.x + b.w]) if (u >= lo.x && u <= hi.x) xs.add(u);
    for (const v of [b.y, b.y + b.h]) if (v >= lo.y && v <= hi.y) ys.add(v);
  }
  let best: Pt | undefined, distance = Infinity;
  for (const v of ys) for (const u of xs) {
    const d = (u - near.x) ** 2 + (v - near.y) ** 2;
    if (d < distance && fits(u, v)) { best = { x: u, y: v }; distance = d; }
  }
  return best;
}

const SPACE = 16; // between a placed part and its neighbors

// The corners at which a part of size `w` by `h` stands clear on layer r: those
// between `lo` and `hi` outside the obstacles. `shape` is the board holding the
// part, where it is not on this one yet.
function spotsFor(ctx: Ctx, zone: NodeId, r: number, { w, h }: Size, id: NodeId, shape: Ctx = ctx) {
  const { area, blocked } = region(ctx, zone, r, id);
  const box = { x: 0, y: 0, w, h };
  const e = extent(shape, id, held(shape, id, box));
  const shapes = placementShapes(shape, id, box);
  const obstaclesFor = (gap: number) => shapes.flatMap(s => blocked.map(b => ({
    x: b.x - s.x - s.w - gap, y: b.y - s.y - s.h - gap, w: b.w + s.w + 2 * gap, h: b.h + s.h + 2 * gap,
  })));
  const room = standingRoom(ctx, zone, r, { area });
  const lo = { x: room.x - e.x, y: room.y - e.y };
  // Not `room.w` and `room.h`, which stop at zero: a region can be too small.
  const hi = { x: area.x + area.w - SIDE - e.x - e.w, y: area.y + area.h - e.y - e.h };
  return { lo, hi, obstaclesFor };
}

// Whether a layer takes a part without growing. `shape` is as for `spotsFor`.
export function hasRoom(ctx: Ctx, zone: NodeId, r: number, id: NodeId, shape: Ctx = ctx): boolean {
  const size = shape.p.boxes[id] ?? arrangePart({ ...shape, p: structuredClone(shape.p) }, id);
  const { lo, hi, obstaclesFor } = spotsFor(ctx, zone, r, size, id, shape);
  return [SPACE, 2].some(gap => !!nearestFit(obstaclesFor(gap), lo, hi, lo));
}

// Keep a placement in the space already available before growing the zone.
export function findSpot(ctx: Ctx, zone: NodeId, r: number, { w, h }: Size, skip: NodeId, near?: Pt, above?: number): Pt {
  const { lo, hi, obstaclesFor } = spotsFor(ctx, zone, r, { w, h }, skip);
  const obstacles = obstaclesFor(SPACE);
  const aim = near ?? lo;
  const right = () => Math.max(lo.x, hi.x, ...obstacles.map(b => b.x + b.w));
  if (above !== undefined && above >= lo.y) {
    // Hint can widen a crowded row to keep its new wire flowing down.
    const y = Math.max(lo.y, Math.min(above, hi.y));
    const upper = nearestFit(obstacles, lo, { x: hi.x, y }, aim)
      ?? nearestFit(obstacles, lo, { x: right(), y }, aim);
    if (upper) return upper;
  }
  // Use smaller clearance in a tight workspace before growing it.
  const spot = nearestFit(obstacles, lo, hi, aim) ?? nearestFit(obstaclesFor(2), lo, hi, aim);
  if (spot) return spot;
  // Widen upper layers first: growing them vertically displaces the floor below.
  if (r >= 1) return nearestFit(obstacles, lo, { x: right(), y: Math.max(lo.y, hi.y) }, aim)!;
  // The board's floor and the last arm widen toward the pointer without
  // moving anything: a window has more room beside the work than under it. The
  // board widens to either side, and a spot left of `lo` is for `widenLeft`.
  const holder = ctx.parts.byId.get(zone);
  if (near && (holder?.kind === 'machine' || holder?.kind === 'arm' && holder.holder !== undefined && ctx.children.get(holder.holder)?.at(-1) === zone)) {
    const left = holder.kind === 'machine' ? Math.min(lo.x, ...obstacles.map(b => b.x)) : lo.x;
    const beside = nearestFit(obstacles, { x: left, y: lo.y }, { x: right(), y: hi.y }, aim);
    if (beside) return beside;
  }
  const bottom = Math.max(lo.y, hi.y, ...obstacles.map(b => b.y + b.h));
  return nearestFit(obstacles, lo, { x: Math.max(lo.x, hi.x), y: bottom }, aim)!;
}

// Widens the board `dx` to the left, leaving what stands on it where it is.
function widenLeft(ctx: Ctx, root: NodeId, dx: number) {
  const box = ctx.p.boxes[root];
  box.x -= dx; box.w += dx;
  ctx.p.floors[root].w += dx;
  for (const r of ctx.p.islands[root] ?? []) r.w += dx;
  for (const id of ctx.children.get(root) ?? []) if (ctx.p.boxes[id]) ctx.p.boxes[id].x += dx;
}

// Takes away the islands and band a zone no longer has anything on.
function dropLayers(ctx: Ctx, zone: NodeId, top: number) {
  const islands = ctx.p.islands[zone] ?? [];
  const floor = ctx.p.floors[zone], box = ctx.p.boxes[zone];
  const kids = (ctx.children.get(zone) ?? []).flatMap(id => ctx.p.boxes[id] ?? []);
  while (islands.length && islands.length + 1 > top) {
    // The highest island starts at the top; the rest shrink and move up by its height.
    const { h } = islands.pop()!;
    for (const isl of islands) isl.h -= h;
    for (const b of kids) b.y -= h;
    floor.y -= h;
    box.h -= h;
  }
  if (!islands.length) delete ctx.p.islands[zone];
  if (top > 0 || !banded(ctx, zone)) return;
  const dy = floor.y - K.TITLE;
  for (const b of kids) { b.x -= K.BAND; b.y -= dy; }
  box.w -= 2 * K.BAND;
  box.h -= dy + K.BAND;
  ctx.p.floors[zone] = { x: 0, y: K.TITLE, w: box.w, h: floor.h };
}

// Gives a zone the layers its parts and inputs need.
function ensureLayers(ctx: Ctx, zone: NodeId) {
  let top = neededLayers(ctx, zone);
  // Keep a reserved step through unrelated edits while its input waits.
  const existing = (ctx.p.islands[zone]?.length ?? 0) + (banded(ctx, zone) ? 1 : 0);
  if (existing > top) for (const id of ctx.children.get(zone) ?? []) {
    for (const q of ctx.parts.byId.get(id)!.sockets) if (q.missing) top = Math.max(top, Math.min(existing, rel(ctx.parts, zone, q.layer)));
  }
  if (top >= 1 && !banded(ctx, zone)) {
    const floor = ctx.p.floors[zone];
    const hasWork = (ctx.children.get(zone) ?? []).some(id => layerOfPart(ctx, id) === 1);
    const room = headOf(ctx, zone, 1, top) + (hasWork ? K.PILL + K.BH + K.PILL + K.GAPY : 12) * regionUnit(ctx, zone, 1);
    for (const id of ctx.children.get(zone) ?? []) { const b = ctx.p.boxes[id]; if (b) { b.x += K.BAND; b.y += room; } }
    for (const r of ctx.p.islands[zone] ?? []) { r.x += K.BAND; r.y += room; }
    ctx.p.boxes[zone].w += 2 * K.BAND;
    ctx.p.boxes[zone].h += room + K.BAND;
    ctx.p.floors[zone] = { x: K.BAND, y: floor.y + room, w: floor.w, h: floor.h };
  }
  dropLayers(ctx, zone, top);
  const part = ctx.parts.byId.get(zone)!;
  const islands = ctx.p.islands[zone] ?? [];
  if (islands.length) {
    const dx = terraced(part) ? 0 : Math.max(0, titleWidth(part) - islands[0].x);
    for (const isl of islands) {
      isl.x += dx;
      isl.h += isl.y;
      isl.y = 0;
    }
    if (dx) for (const id of ctx.children.get(zone) ?? []) {
      const b = ctx.p.boxes[id];
      if (b && layerOfPart(ctx, id) >= 2) b.x += dx;
    }
  }
  for (let r = islands.length + 2; r <= top; r++) {
    const under = islands.at(-1);
    const u = regionUnit(ctx, zone, r);
    const h = headOf(ctx, zone, r, top) + (K.PILL + K.BH + K.PILL + K.GAPY) * u;
    for (const id of ctx.children.get(zone) ?? []) {
      const b = ctx.p.boxes[id];
      if (b) b.y += h;
    }
    ctx.p.floors[zone].y += h;
    ctx.p.boxes[zone].h += h;
    for (const isl of islands) isl.h += h;
    islands.push({ x: terraced(part) ? 0 : under ? under.x + 8 * u : titleWidth(part), y: 0, w: Math.max(200 * u, portsWidth(part, portLayers(ctx, zone).get(r), u) + (2 * K.PAD + 60) * u), h });
  }
  if (islands.length) ctx.p.islands[zone] = islands;
}

// Grows a zone, Match or layer so that what stands in it fits.
function fitContents(ctx: Ctx, id: NodeId) {
  const part = ctx.parts.byId.get(id)!;
  const box = ctx.p.boxes[id];
  if (!box) return;
  const kids = (ctx.children.get(id) ?? []).filter(k => ctx.p.boxes[k]);
  const need = { w: 0, h: 0 };
  const want = (r: Rect, right: number, bottom: number) => {
    need.w = Math.max(need.w, r.x + r.w + right);
    need.h = Math.max(need.h, r.y + r.h + bottom);
  };
  // Shrink what was placed with room for arms, about its middle.
  if (part.armless) {
    const size = naturalSize(part);
    box.x += (box.w - size.w) / 2;
    Object.assign(box, size);
    return;
  }
  if (part.shape === 'match') { fillMatch(ctx, id, box); return; }
  if (part.shape !== 'zone') {
    const size = naturalSize(part);
    // Wider type tags grow a block to both sides, keeping its wire points'
    // column.
    const grow = Math.max(0, size.w - box.w);
    box.x -= grow / 2;
    box.w += grow;
    box.h = Math.max(box.h, size.h);
    return;
  }
  const ports = portLayers(ctx, id);
  const floor = ctx.p.floors[id];
  const islands = ctx.p.islands[id] ?? [];
  if (islands.length) {
    const oldTops = islands.map((isl, i) => islands[i + 1] ? islands[i + 1].y + islands[i + 1].h : isl.y);
    // Grow islands from the highest down. Their own regions start below
    // the island above, so growth there shifts the next region down.
    for (let i = islands.length - 1; i >= 0; i--) {
      const isl = islands[i], above = islands[i + 1], u = regionUnit(ctx, id, i + 2);
      const top = above ? above.y + above.h : isl.y;
      const dy = top - oldTops[i];
      isl.h = Math.max(isl.h + dy, top - isl.y + headOf(ctx, id, i + 2) + 12 * u);
      if (above) isl.w = Math.max(isl.w, above.x + above.w + 8 * u - isl.x);
      for (const k of kids) {
        if (layerOfPart(ctx, k) !== i + 2) continue;
        ctx.p.boxes[k].y += dy;
        const b = extent(ctx, k);
        isl.w = Math.max(isl.w, b.x + b.w + K.PAD * u - isl.x);
        isl.h = Math.max(isl.h, b.y + b.h + 12 * u - isl.y);
      }
      isl.w = Math.max(isl.w, portsWidth(part, ports.get(i + 2), u) + (2 * K.PAD + (ports.has(i + 2) ? 60 : 0)) * u,
        terraced(part) ? 0 : islandRailWidth(part, ports.get(i + 1), regionUnit(ctx, id, i + 1)));
    }
  }
  if (banded(ctx, id)) {
    const top = regionTop(ctx, id, 1), u = regionUnit(ctx, id, 1);
    const previousFloorY = floor.y;
    floor.y = Math.max(floor.y, top + headOf(ctx, id, 1) + 12 * u);
    for (const k of kids) {
      if (layerOfPart(ctx, k) !== 1 || ctx.p.boxes[k].y > previousFloorY) continue;
      const b = ctx.p.boxes[k];
      b.y = Math.max(b.y, top + headOf(ctx, id, 1) + b.y - extent(ctx, k).y);
      const e = extent(ctx, k);
      floor.y = Math.max(floor.y, e.y + e.h + 12 * u);
    }
    for (const k of kids) if (layerOfPart(ctx, k) === 0) ctx.p.boxes[k].y += floor.y - previousFloorY;
    box.h += floor.y - previousFloorY;
  }
  const fl = { w: floor.x + floor.w, h: floor.y + floor.h };
  for (const k of kids) {
    if (layerOfPart(ctx, k) !== 0) continue;
    const b = extent(ctx, k);
    fl.w = Math.max(fl.w, b.x + b.w + K.PAD);
    fl.h = Math.max(fl.h, b.y + b.h + K.RESULT);
  }
  const result = part.sockets.find(s => s.key === 'result');
  fl.h = Math.max(fl.h, regionTop(ctx, id, 0) + headOf(ctx, id, 0) + K.RESULT + 10);
  fl.w = Math.max(fl.w, floor.x + portsWidth(part, ports.get(0)) + Math.max(2 * K.PAD, part.kind === 'arm' ? titleRailExtra(part) : 0), floor.x + (result ? resultW(part, result) + 2 * resultMargin(part) : 0));
  floor.w = fl.w - floor.x;
  floor.h = fl.h - floor.y;
  const hasBand = banded(ctx, id);
  const foot = hasBand ? K.BAND : 0;
  if (!islands.length) {
    const r = hasBand ? 1 : 0;
    if (ports.has(r)) need.w = Math.max(need.w, portsWidth(part, ports.get(r), regionUnit(ctx, id, r)) + titleRailExtra(part));
  }
  for (const k of kids) want(extent(ctx, k), K.PAD, 14);
  for (const isl of islands) want(isl, K.BAND, 0);
  want(floor, foot, foot);
  need.w = Math.max(need.w, portsWidth(part, ports.get(1), regionUnit(ctx, id, 1)) + 2 * (K.PAD + (part.kind === 'machine' ? K.BAND : 0)), titleWidth(part),
    islands[0] ? islands[0].x + islands[0].w + K.BAND : 0);
  box.w = Math.max(box.w, need.w);
  box.h = Math.max(box.h, need.h);
  floor.w = box.w - 2 * floor.x;
  floor.h = box.h - floor.y - foot;
  if (part.kind === 'machine') widenForTags(ctx, id);
}

// A Match short of room for its arms keeps them out of sight until resized.
export function cramped(ctx: Ctx, id: NodeId): boolean {
  const arms = ctx.children.get(id) ?? [], b = ctx.p.boxes[id];
  if (ctx.parts.byId.get(id)?.shape !== 'match' || !arms.length || !arms.every(arm => ctx.p.boxes[arm])) return false;
  const need = matchSize(ctx, id, arms.map(arm => ctx.p.boxes[arm]));
  return b.w < need.w - 0.5 || b.h < need.h - 0.5;
}

// The box a Match short of room would take, about the middle of its top.
function grownMatch(ctx: Ctx, id: NodeId): Rect | undefined {
  const b = ctx.p.boxes[id], up = ctx.parts.byId.get(id)!.holder!, arms = ctx.children.get(id) ?? [];
  const need = matchSize(ctx, id, arms.map(arm => ctx.p.boxes[arm])), own = naturalSize(ctx.parts.byId.get(id)!);
  const w = Math.max(b.w, need.w, own.w), h = Math.max(b.h, need.h, own.h);
  if (w === b.w && h === b.h) return;
  const { area } = region(ctx, up, layerOfPart(ctx, id), id);
  const wall = area.x + 4 + b.x - extent(ctx, id).x;
  return { x: Math.max(b.x - (w - b.w) * factor(ctx, id) / 2, Math.min(b.x, wall)), y: b.y, w, h };
}

// The parts that keep a Match from growing to that box.
export function blockersOf(ctx: Ctx, id: NodeId): NodeId[] {
  const b = ctx.p.boxes[id], up = ctx.parts.byId.get(id)!.holder!, grown = grownMatch(ctx, id);
  if (!grown) return [];
  const now = placementShapes(ctx, id, b), next = placementShapes(ctx, id, grown);
  return (ctx.children.get(up) ?? []).filter(k => k !== id && ctx.p.boxes[k]
    && placementShapes(ctx, k, ctx.p.boxes[k]).some(s => next.some(r => overlaps(r, s)) && !now.some(r => overlaps(r, s))));
}

// Grows a standing Match about the middle of its top. With nothing in its arms
// to hide, it stays small rather than grow over a neighbor.
function growMatch(ctx: Ctx, id: NodeId) {
  const b = ctx.p.boxes[id], arms = ctx.children.get(id) ?? [], grown = grownMatch(ctx, id);
  if (!grown) return fitContents(ctx, id);
  const empty = !arms.some(arm => ctx.children.get(arm)?.length) && !ctx.links.some(l => arms.includes(l.from.node) || arms.includes(l.to.node));
  if (empty && blockersOf(ctx, id).length) return;
  // The size comes from fitting the contents.
  b.x = grown.x;
  fitContents(ctx, id);
}

// How far a part must move down for each of its input dots to stand a drag
// apart from the outlet dot of a part above it, so that either can be wired.
function uncover(ctx: Ctx, upper: NodeId, lower: NodeId) {
  const a = ctx.p.boxes[upper], b = ctx.p.boxes[lower], f = factor(ctx, upper), g = factor(ctx, lower);
  const out = outletPill(ctx.parts.byId.get(upper)!, a.w, a.h);
  if (out?.side !== 'bottom') return 0;
  const from = tagAnchor(out.rect, out.side, out.boxed), beside = 2 * K.PLUG_R + K.DOT_OUT;
  // Between the tags' edges: both dots standing out, and the space between parts.
  const reach = SPACE + 2 * (K.PLUG_R + K.DOT_OUT);
  return Math.max(0, ...topTagLayout(ctx, ctx.parts.byId.get(lower)!, b.w).map(({ at }) => {
    const dy = a.y + from.y * f + reach - b.y - at.y * g;
    return Math.abs(a.x + from.x * f - b.x - at.x * g) < beside && b.y > a.y ? dy : 0;
  }));
}

// Keeps a part inside its region, moving it in from the left and top.
function clampIn(ctx: Ctx, id: NodeId) {
  const up = ctx.parts.byId.get(id)!.holder;
  if (up === undefined) return;
  const b = ctx.p.boxes[id];
  const { area } = region(ctx, up, layerOfPart(ctx, id), id);
  b.x = Math.max(b.x, area.x + 4 + b.x - extent(ctx, id).x);
  b.y = Math.max(b.y, area.y + b.y - extent(ctx, id).y);
}

// A part can grow into a neighbor: a wire gives a Build its input tags, or a
// Match its arms. Moves the lower of two such parts down to clear the upper,
// leaving room for a wire where one feeds the other; fitting the zone then
// makes room.
function separate(ctx: Ctx, zone: NodeId) {
  if (ctx.parts.byId.get(zone)?.shape !== 'zone') return;
  const kids = (ctx.children.get(zone) ?? []).filter(id => ctx.p.boxes[id])
    .sort((a, b) => ctx.p.boxes[a].y - ctx.p.boxes[b].y);
  const shapes = (id: NodeId) => placementShapes(ctx, id, ctx.p.boxes[id]);
  kids.forEach((id, i) => {
    const over = kids.slice(0, i).filter(k => layerOfPart(ctx, k) === layerOfPart(ctx, id));
    const above = over.flatMap(k => {
      const room = ctx.links.some(w => w.from.node === k && w.to.node === id) ? SPACE : 0;
      return shapes(k).map(a => ({ ...a, h: a.h + room, room }));
    });
    for (;;) {
      const dy = Math.max(0, ...shapes(id).flatMap(s => above.filter(a => overlaps(a, s)).map(a => a.y + a.h - a.room + SPACE - s.y)));
      if (!dy) break;
      ctx.p.boxes[id].y += dy;
    }
    ctx.p.boxes[id].y += Math.max(0, ...over.map(k => uncover(ctx, k, id)));
  });
}

export const center = (b: Rect): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

// Brings the presentation up to date with the board: new parts get a free
// place on their layer, a part whose layer changed moves to it, and zones
// grow just enough to hold what they hold. Nothing else moves.
export type Placed = { id: NodeId } & ({ corner: Pt; size?: Size } | { center: Pt } | { above: Pt });

export const GRID = 6;
const snapped = ({ x, y }: Pt): Pt => ({ x: Math.round(x / GRID) * GRID, y: Math.round(y / GRID) * GRID });
// The corner a hand-placed part is held at, snapped to a fine grid. `w` and `h`
// are its size in its holder's coordinates.
export function heldCorner(placed: Placed, { w, h }: Size): Pt | undefined {
  if ('corner' in placed) return snapped(placed.corner);
  if ('center' in placed) return snapped({ x: placed.center.x - w / 2, y: placed.center.y - h / 2 });
}

// A pipe that steps sideways by no more than this reads as a misalignment,
// not as a route: its ends could line up. A hand-placed part reaches this far
// to put a wire point over another, and connecting a pipe lines it up from
// this far.
export const ALIGN_REACH = 12;
// A short drop that steps sideways by up to this still reads as a kink. A fresh
// board lines such pipes up where a block or an input tag can slide.
export const KINK_REACH = 32;

// Moves a hand-placed corner sideways so that a wire to or from the part runs
// straight.
function alignedX(ctx: Ctx, id: NodeId, up: NodeId, at: Pt, w: number): number {
  const holder = ctx.parts.byId.get(up)!;
  if (holder.shape !== 'zone') return at.x;
  const tags = zonePortTags(ctx, holder);
  const floor = ctx.p.floors[up], result = holder.sockets.find(s => s.key === 'result');
  const goal = result && floor && tagAnchor(resultPill(holder, floor, result, ctx), 'top', isBoxed(result, resultTyped(holder))).x;
  // A part's wire points, from its left edge, in its holder's coordinates.
  const plugs = (node: NodeId, width: number) => {
    const part = ctx.parts.byId.get(node)!, f = factor(ctx, node);
    const out = outletPill(part, width, ctx.p.boxes[node]?.h ?? K.BH);
    return [
      ...topTagLayout(ctx, part, width).map(t => ({ key: t.s.key, x: t.at.x * f })),
      ...(out?.side === 'bottom' ? [{ key: 'out', x: tagAnchor(out.rect, 'bottom', out.boxed).x * f }] : []),
    ];
  };
  const own = plugs(id, w);
  const siblings = (ctx.children.get(up) ?? []).filter(k => k !== id && ctx.p.boxes[k]);
  const xOf = (node: NodeId, key: string) => {
    if (node === up) return key === 'result' ? goal : tags.find(t => t.o.key === key)?.at.x;
    if (!siblings.includes(node)) return;
    const x = plugs(node, ctx.p.boxes[node].w).find(p => p.key === key)?.x;
    return x === undefined ? undefined : ctx.p.boxes[node].x + x;
  };
  const wired = ctx.links.flatMap(({ from, to }) => {
    const mine = from.node === id ? from : to.node === id ? to : undefined;
    if (!mine) return [];
    const other = mine === from ? to : from;
    const a = own.find(p => p.key === portKey(mine.port))?.x, b = xOf(other.node, portKey(other.port));
    return a === undefined || b === undefined ? [] : [b - a - at.x];
  });
  // Unwired, it takes the column of a dock it is within the grid of.
  const docks = [goal, ...tags.map(t => t.at.x)].filter(x => x !== undefined);
  const near = (offsets: number[], reach: number) => offsets.filter(d => Math.abs(d) <= reach).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  const dx = near(wired, ALIGN_REACH) ?? near(own.flatMap(p => docks.map(x => x - p.x - at.x)), GRID);
  return at.x + (dx ?? 0);
}

// Where a pipe inside `zone` leaves and arrives, in the zone's coordinates, when
// it drops from a bottom outlet or an input tag onto a top socket or the result.
// `node` is the block at that end, absent for the zone's own tag.
type PipeEnd = { node?: NodeId; x: number; y: number };
function pipeEnds(ctx: Ctx, zone: NodeId, { from, to }: Wire, ports: ReturnType<typeof zonePortTags>): [PipeEnd, PipeEnd] | undefined {
  const part = ctx.parts.byId.get(zone)!;
  let a: PipeEnd | undefined, b: PipeEnd | undefined;
  if (from.node === zone && from.port.kind === 'port') {
    const tag = ports.find(t => t.o.key === portKey(from.port));
    if (tag) a = { x: tag.at.x, y: tag.at.y };
  } else if (from.port.kind === 'out' && ctx.parts.byId.get(from.node)?.holder === zone && ctx.p.boxes[from.node]) {
    const box = ctx.p.boxes[from.node], out = outletPill(ctx.parts.byId.get(from.node)!, box.w, box.h);
    const f = factor(ctx, from.node);
    if (out?.side === 'bottom') {
      const at = tagAnchor(out.rect, 'bottom', out.boxed);
      a = { node: from.node, x: box.x + at.x * f, y: box.y + at.y * f };
    }
  }
  const typeBox = (owner: NodeId, port: string) => {
    const tag = (owner === zone ? ports : zonePortTags(ctx, ctx.parts.byId.get(owner)!)).find(t => t.o.outlet?.kind === 'port' && t.o.outlet.port === port);
    return tag?.boxed ? tagBox(tag.pill, tag.u) : undefined;
  };
  if (to.port.kind === 'type' && (to.node === zone || ctx.parts.byId.get(to.node)?.holder === zone) && ctx.parts.byId.get(to.node)!.shape === 'zone') {
    // A type into a zone's input tag, its own or a zone's standing in it.
    const box = typeBox(to.node, to.port.port), own = to.node === zone;
    const at = own ? { x: 0, y: 0 } : ctx.p.boxes[to.node], f = own ? 1 : factor(ctx, to.node);
    if (box && at) b = { x: at.x + (box.x + box.w / 2) * f, y: at.y + (box.y + box.h / 2) * f };
  } else if (to.node === zone && to.port.kind === 'result') {
    const result = part.sockets.find(s => s.key === 'result' && !s.capped), floor = ctx.p.floors[zone];
    if (result && floor) b = tagAnchor(resultPill(part, floor, result, ctx), 'top', isBoxed(result, resultTyped(part)));
  } else if (ctx.parts.byId.get(to.node)?.holder === zone && ctx.parts.byId.get(to.node)!.shape === 'block' && ctx.p.boxes[to.node]) {
    const box = ctx.p.boxes[to.node], target = ctx.parts.byId.get(to.node)!, f = factor(ctx, to.node);
    const inlet = topTagLayout(ctx, target, box.w).find(t => !t.s.capped && t.s.key === portKey(to.port));
    if (inlet) b = { node: to.node, x: box.x + inlet.at.x * f, y: box.y + inlet.at.y * f };
  }
  return a && b && b.y > a.y ? [a, b] : undefined;
}

const STRAIGHT = 1e-6;

// Lines up pipes inside each zone whose ends are within ALIGN_REACH of each
// other, by moving a block sideways together with the blocks it is already
// piped straight to. A part the player owns or that is not `free` stays put,
// as do other parts and pipes: a move is refused if the column would overlap
// anything or leave its layer, or if it would put a small step into another
// pipe. `only` limits the work to these pipes, such as those just connected.
export function straightenPipes(ctx: Ctx, free: (id: NodeId) => boolean, only?: ReadonlySet<string>) {
  const zoneOf = (w: Wire) => {
    const holder = w.from.port.kind === 'port' ? w.from.node : ctx.parts.byId.get(w.from.node)?.holder;
    const target = w.to.port.kind === 'result' || (w.to.port.kind === 'type' && w.to.node === holder) ? w.to.node : ctx.parts.byId.get(w.to.node)?.holder;
    return holder !== undefined && holder === target && ctx.p.floors[holder] ? holder : undefined;
  };
  const byZone = Map.groupBy(ctx.links.filter(w => zoneOf(w) !== undefined), w => zoneOf(w)!);
  for (const zone of ctx.parts.order) {
    const links = byZone.get(zone);
    if (!links || ctx.parts.byId.get(zone)?.shape !== 'zone') continue;
    // Input tags follow the inlets they nearly meet, so read them afresh after a move.
    let ports = zonePortTags(ctx, ctx.parts.byId.get(zone)!);
    const ends = () => new Map(links.flatMap(w => { const e = pipeEnds(ctx, zone, w, ports); return e ? [[w, e] as const] : []; }));
    for (const wire of links.filter(w => !only || only.has(w.id))) {
      const pipe = pipeEnds(ctx, zone, wire, ports);
      if (!pipe) continue;
      const dx = pipe[0].x - pipe[1].x;
      if (Math.abs(dx) <= STRAIGHT || Math.abs(dx) > ALIGN_REACH) continue;
      const now = ends();
      // As on a fresh board, a source with one use moves to its inlet, which
      // then stays free to line up below; a shared source keeps its place.
      const uses = links.filter(w => w.from.node === wire.from.node && portKey(w.from.port) === portKey(wire.from.port)).length;
      const order = [[pipe[0], -dx], [pipe[1], dx]] as const;
      for (const [end, by] of uses === 1 ? order : order.toReversed()) {
        if (end.node === undefined || !shiftColumn(ctx, zone, end.node, by, now, free)) continue;
        ports = zonePortTags(ctx, ctx.parts.byId.get(zone)!);
        break;
      }
    }
  }
}

function shiftColumn(ctx: Ctx, zone: NodeId, start: NodeId, dx: number, ends: ReadonlyMap<Wire, [PipeEnd, PipeEnd]>, free: (id: NodeId) => boolean): boolean {
  // The blocks piped straight to `start`, in either direction.
  const column = new Set([start]);
  for (const id of column) {
    for (const [, [a, b]] of ends) {
      if (Math.abs(a.x - b.x) > STRAIGHT || (a.node !== id && b.node !== id)) continue;
      const other = a.node === id ? b : a;
      if (other.node === undefined) return false;
      column.add(other.node);
    }
  }
  if ([...column].some(id => !free(id) || ctx.parts.byId.get(id)?.shape !== 'block')) return false;
  for (const id of column) {
    const r = layerOfPart(ctx, id), { area, blocked } = region(ctx, zone, r, column);
    for (const shape of placementShapes(ctx, id, { ...ctx.p.boxes[id], x: ctx.p.boxes[id].x + dx })) {
      if (shape.x < area.x - STRAIGHT || shape.x + shape.w > area.x + area.w + STRAIGHT || blocked.some(b => overlaps(b, shape))) return false;
    }
  }
  // Pipes leaving the column keep their step, or step by at least the reach.
  for (const [, [a, b]] of ends) {
    const ma = a.node !== undefined && column.has(a.node), mb = b.node !== undefined && column.has(b.node);
    if (ma === mb) continue;
    const before = Math.abs(a.x - b.x), after = Math.abs(a.x + (ma ? dx : 0) - b.x - (mb ? dx : 0));
    if (after > STRAIGHT && after <= ALIGN_REACH && !(before > STRAIGHT && before <= ALIGN_REACH && after < before)) return false;
  }
  for (const id of column) ctx.p.boxes[id].x += dx;
  return true;
}

// A board stored before zones were terraced had each step above layer 1 in the
// middle. Its blocks move to the left.
function leftenSteps(ctx: Ctx) {
  for (const zone of ctx.parts.order) {
    const part = ctx.parts.byId.get(zone)!;
    if (!terraced(part) || !banded(ctx, zone)) continue;
    ctx.p.islands[zone]?.forEach((isl, i) => {
      if (!isl.x) return;
      const kids = (ctx.children.get(zone) ?? []).filter(id => ctx.p.boxes[id] && layerOfPart(ctx, id) === i + 2);
      const dx = kids.length ? K.PAD * regionUnit(ctx, zone, i + 2) - Math.min(...kids.map(id => extent(ctx, id).x)) : 0;
      for (const id of kids) ctx.p.boxes[id].x += Math.min(0, dx);
      Object.assign(isl, { x: 0, w: isl.x + isl.w });
    });
  }
}

export function settle(ctx: Ctx, root: NodeId, placed?: Placed, opening?: true | LevelPlan) {
  const { p, parts } = ctx;
  const ready = new Set<NodeId>();
  const ensure = (id: NodeId) => {
    if (ready.has(id) || parts.byId.get(id)?.shape !== 'zone' || !p.floors[id]) return;
    ready.add(id);
    ensureLayers(ctx, id);
  };
  for (const map of [p.boxes, p.floors, p.islands, p.moved]) for (const id of Object.keys(map)) if (!parts.byId.has(id)) delete map[id];
  if (!p.boxes[root] || !p.floors[root]) { arrange(ctx, root, opening); return; }
  leftenSteps(ctx);
  const standing = new Set(Object.keys(p.boxes));
  for (const id of parts.order) {
    const part = parts.byId.get(id)!;
    if (part.shape === 'zone' && !p.floors[id]) delete p.boxes[id];
  }
  for (const id of parts.order) {
    const part = parts.byId.get(id)!;
    const up = part.holder;
    if (up === undefined) continue;
    ensure(up);
    if (part.kind === 'arm') {
      p.boxes[id] ??= { x: K.ARM_SIDE, y: K.HEAD, ...arrangePart(ctx, id) };
      ensure(id);
      continue;
    }
    const r = layerOfPart(ctx, id);
    const b = p.boxes[id];
    if (!b || placed?.id === id) {
      let size = b ?? arrangePart(ctx, id);
      if (placed?.id === id && 'corner' in placed && placed.size) {
        p.boxes[id] = { ...size };
        resizePart(ctx, id, placed.size);
        size = p.boxes[id];
      }
      const { w, h } = size;
      let at: Pt | undefined, above: number | undefined;
      if (placed?.id === id) {
        const f = factor(ctx, id);
        if ('above' in placed) {
          const out = outletPill(part, w, h), e = extent(ctx, id, held(ctx, id, { x: 0, y: 0, w, h }));
          above = placed.above.y - e.y - e.h - 16;
          at = { x: placed.above.x - (out ? tagAnchor(out.rect, out.side, out.boxed).x : w / 2) * f, y: above - 8 };
        } else {
          at = heldCorner(placed, { w: w * f, h: h * f });
          if (at && part.shape === 'block') at.x = alignedX(ctx, id, up, at, w);
        }
      }
      const spot = findSpot(ctx, up, r, { w, h }, id, at, above);
      p.boxes[id] = { ...spot, w, h };
      // Only a spot off the board's left edge lies this far out.
      const out = r === 0 && up === root ? ctx.p.floors[root].x + SIDE - extent(ctx, id).x : 0;
      if (out > 0.5) widenLeft(ctx, root, out);
    } else if (parts.byId.get(up)?.shape === 'zone' && layerAt(ctx, up, center(held(ctx, id))) !== r) {
      // It goes to the nearest room on its new layer, keeping its column.
      Object.assign(b, findSpot(ctx, up, r, b, id, { x: b.x, y: b.y }));
    }
    ensure(id);
    clampIn(ctx, id);
  }
  ensure(root);
  for (const id of [...parts.order].reverse()) {
    separate(ctx, id);
    if (standing.has(id) && parts.byId.get(id)!.shape === 'match') growMatch(ctx, id);
    else fitContents(ctx, id);
  }
  // A wire into a zone or Match moves its job input beside it, as when opening.
  flankHolders(ctx, root, { nodes: [...ctx.parts.byId.values()].map(p => p.node), wires: [...ctx.links] });
  terrace(ctx);
}

// The least size of a part: its contents and plugs.
export function leastSize(ctx: Ctx, id: NodeId): Size {
  const part = ctx.parts.byId.get(id)!;
  if (part.shape === 'block') return naturalSize(part);
  if (part.shape === 'match') {
    const own = naturalSize(part);
    const need = matchSize(ctx, id, (ctx.children.get(id) ?? []).map(arm => leastSize(ctx, arm)));
    return { w: Math.max(own.w, need.w), h: Math.max(own.h, need.h) };
  }
  const probe: Ctx = { ...ctx, p: structuredClone(ctx.p) };
  const b = probe.p.boxes[id], floor = probe.p.floors[id];
  if (floor && banded(probe, id)) { b.w = floor.x + K.BAND; b.h = floor.y + K.BAND; }
  else { b.w = 0; b.h = floor ? floor.y : 0; }
  if (floor) { floor.w = 0; floor.h = 0; }
  for (const isl of terraced(part) ? probe.p.islands[id] ?? [] : []) isl.w = 0;
  fitContents(probe, id);
  return { w: Math.max(part.kind === 'arm' ? 150 : 0, b.w), h: b.h };
}

export function dividerRange(ctx: Ctx, left: NodeId) {
  const arm = ctx.parts.byId.get(left);
  if (arm?.kind !== 'arm' || arm.holder === undefined) return;
  const arms = ctx.children.get(arm.holder)!;
  const right = arms[arms.indexOf(left) + 1];
  if (right === undefined) return;
  return { right, min: Math.min(0, leastSize(ctx, left).w - ctx.p.boxes[left].w),
    max: Math.max(0, ctx.p.boxes[right].w - leastSize(ctx, right).w) };
}

export function tradeArmWidth(ctx: Ctx, left: NodeId, right: NodeId, dx: number) {
  const l = ctx.p.boxes[left], r = ctx.p.boxes[right];
  sizeZone(ctx, left, l.w + dx, l.h);
  sizeZone(ctx, right, r.w - dx, r.h);
  r.x += dx;
}

// Resizes a part to at least its least size; a zone's floor follows.
function resizePart(ctx: Ctx, id: NodeId, size: Size) {
  const least = leastSize(ctx, id);
  const b = ctx.p.boxes[id];
  const w = Math.max(least.w, size.w), h = Math.max(least.h, size.h);
  if (ctx.parts.byId.get(id)?.shape === 'match') {
    const arms = ctx.children.get(id) ?? [];
    let trim = Math.max(0, matchSize(ctx, id, arms.map(arm => ctx.p.boxes[arm])).w - w);
    for (const arm of arms.toReversed()) {
      const col = ctx.p.boxes[arm];
      const cut = Math.min(trim, Math.max(0, col.w - leastSize(ctx, arm).w));
      sizeZone(ctx, arm, col.w - cut, h - K.HEAD - K.ARM_FOOT);
      trim -= cut;
    }
  }
  sizeZone(ctx, id, w, h);
}

// The walls a resize drags; the opposite ones stay put.
export interface Sides { left?: boolean; top?: boolean }

// How far a part's left and top walls can move in before meeting its contents.
function slack(ctx: Ctx, id: NodeId): Size {
  const part = ctx.parts.byId.get(id)!, b = ctx.p.boxes[id];
  const kids = ctx.children.get(id) ?? [];
  if (part.shape === 'match') {
    return { w: kids.reduce((w, arm) => w + armSlack(ctx, arm), 0), h: Math.min(b.h, ...kids.map(arm => slack(ctx, arm).h)) };
  }
  let { w, h } = b;
  for (const k of kids) {
    const r = layerOfPart(ctx, k), e = extent(ctx, k), { area } = region(ctx, id, r, k);
    w = Math.min(w, e.x - area.x - K.PAD * regionUnit(ctx, id, r));
    h = Math.min(h, e.y - area.y);
  }
  const islands = ctx.p.islands[id] ?? [], top = islands.at(-1);
  if (top) {
    if (!terraced(part)) w = Math.min(w, islands[0].x - titleWidth(part));
    h = Math.min(h, top.h - headOf(ctx, id, islands.length + 1) - 12 * regionUnit(ctx, id, islands.length + 1));
  }
  return { w: Math.max(0, w), h: Math.max(0, h) };
}
const armSlack = (ctx: Ctx, arm: NodeId) => Math.max(0, Math.min(slack(ctx, arm).w, ctx.p.boxes[arm].w - leastSize(ctx, arm).w));

// Moves a part's left wall out by dx and its top wall out by dy, leaving what
// it holds where it stands. A Match gives new width to the column `into`, or
// shares it, and takes width from its first columns.
function stretch(ctx: Ctx, id: NodeId, dx: number, dy: number, into?: NodeId) {
  const b = ctx.p.boxes[id], kids = ctx.children.get(id) ?? [];
  if (ctx.parts.byId.get(id)!.shape === 'match') {
    let trim = Math.max(0, -dx), x: number = K.ARM_SIDE;
    for (const arm of kids) {
      const cut = Math.min(trim, armSlack(ctx, arm));
      trim -= cut;
      stretch(ctx, arm, dx < 0 ? -cut : into === undefined ? dx / kids.length : arm === into ? dx : 0, dy);
      ctx.p.boxes[arm].x = x;
      x += ctx.p.boxes[arm].w + armGutter(ctx, id);
    }
    b.w += dx; b.h += dy;
    return;
  }
  for (const k of kids) { ctx.p.boxes[k].x += dx; ctx.p.boxes[k].y += dy; }
  for (const isl of ctx.p.islands[id] ?? []) { if (terraced(ctx.parts.byId.get(id)!)) isl.w += dx; else isl.x += dx; isl.h += dy; }
  const rail = ctx.parts.byId.get(id)!.kind === 'machine' ? ctx.p.floorInputs : undefined;
  for (const limits of [rail?.approaches, rail?.beyond, rail?.columns]) for (const key in limits) limits[key] += dx;
  sizeZone(ctx, id, b.w + dx, b.h + dy);
}

// The least size a resize from these walls can reach.
export function leastFrom(ctx: Ctx, id: NodeId, { left, top }: Sides): Size {
  if (!left && !top || cramped(ctx, id)) return leastSize(ctx, id);
  const probe: Ctx = { ...ctx, p: structuredClone(ctx.p) };
  const b = ctx.p.boxes[id], room = slack(ctx, id);
  const w = left ? room.w : 0, h = top ? room.h : 0;
  stretch(probe, id, -w, -h);
  const least = leastSize(probe, id);
  return { w: left ? Math.max(least.w, b.w - w) : least.w, h: top ? Math.max(least.h, b.h - h) : least.h };
}

export function resizeTo(ctx: Ctx, id: NodeId, size: Size, sides: Sides = {}) {
  if (sides.left || sides.top) {
    const least = leastFrom(ctx, id, sides), b = ctx.p.boxes[id];
    const dx = sides.left ? Math.max(least.w, size.w) - b.w : 0, dy = sides.top ? Math.max(least.h, size.h) - b.h : 0;
    if (cramped(ctx, id)) { b.w += dx; b.h += dy; }
    else stretch(ctx, id, dx, dy);
    const f = factor(ctx, id);
    b.x -= dx * f; b.y -= dy * f;
    size = { w: sides.left ? b.w : size.w, h: sides.top ? b.h : size.h };
  }
  resizePart(ctx, id, size);
}
