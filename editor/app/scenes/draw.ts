// A scene board as static SVG, drawn by the game's renderer. No DOM here.
import { zoneLabels } from '../../../campaign/container-implementations.mjs';
import type { Beat, SceneBoard, Subject } from '../../../campaign/schema.mjs';
import { rootOf } from '../../graph.ts';
import type { Shift } from '../../level.ts';
import { blankPresentation } from '../board.ts';
import type { Pt, Rect } from '../board.ts';
import { sameFloor, visibleFloor } from '../canvas/framing.ts';
import type { SceneLanding } from '../canvas/framing.ts';
import { context, settle } from '../canvas/geometry.ts';
import { readParts } from '../canvas/parts.ts';
import { renderScene, valueRoom } from '../canvas/render.ts';
import { buildScene } from '../canvas/scene.ts';
import type { Part, Scene } from '../canvas/scene.ts';
import { PALETTES } from '../canvas/theme.ts';
import type { Palette } from '../canvas/theme.ts';
import { assignLayers } from '../layers.ts';
import { exampleInputs, wireValues } from '../../values.ts';
import { overlay, valueRuns } from './animate.ts';
import { drawCallout, placeCallout, resolveSubject } from './subject.ts';

// A small board keeps the scale of one this size instead of filling the screen.
const LEAST = { w: 480, h: 270 };
const MARGIN = 12;

// `animation` goes over `markup` to play the beat; without the editor's styles
// the board stands still as `markup` draws it.
export interface BoardDrawing { viewBox: string; floor: Rect; markup: string; animation: string; callout: string; calloutBox?: Rect }

export function stillBoard({ play: _, ...board }: SceneBoard): SceneBoard {
  return board;
}

// The board on the stage at beat i: its own, or else the last one before it,
// standing still. None before the scene's first board except behind a title card.
export function stageBoard(beats: readonly { board?: SceneBoard }[], i: number, card = false): SceneBoard | undefined {
  if (beats[i].board) return beats[i].board;
  const board = beats.slice(0, i).findLast((b) => b.board)?.board;
  if (board) return stillBoard(board);
  // A title card stands over the board the scene opens on, whole and still.
  const first = card && i === 0 ? beats.find((b) => b.board)?.board : undefined;
  return first && stillBoard(first);
}

type Measured = { floor: Rect; frame: Rect; marks: Map<string, { box: Rect; blueprint?: boolean }> };

// A named zone is the same work after it becomes a blueprint. Likewise, a
// Match can keep its place when the statement above that work is revealed.
function stageMarks({ scene, root, machine: { wires } }: ReturnType<typeof boardGeometry>): Measured['marks'] {
  const marks: Measured['marks'] = new Map();
  const seen = new Set<string>();
  for (const part of scene.nodes) {
    if (part.holder !== root.id) continue;
    const node = part.node;
    let key: string;
    if (node.kind === 'lambda' && node.ports.length) key = `zone:${JSON.stringify(node.ports.map(p => p.name))}`;
    else if (node.kind === 'match' && root.node.kind === 'machine') {
      const source = wires.find(w => w.to.node === part.id && w.to.port.kind === 'scrutinee' && w.from.node === root.id)?.from.port;
      if (source?.kind !== 'port') continue;
      const name = root.node.ports.find(p => p.id === source.port)?.name;
      const arms = scene.nodes.flatMap(a => a.holder === part.id && a.node.kind === 'arm' ? [a.node.ctor] : []);
      key = `match:${JSON.stringify([name, arms])}`;
    } else continue;
    if (seen.has(key)) marks.delete(key);
    else marks.set(key, { box: part, blueprint: node.kind === 'lambda' ? part.blueprint : undefined });
    seen.add(key);
  }
  return marks;
}

// Frame all beats at one scale, using a common landmark for a conversion or
// a type-layer reveal. The floor is the landmark for other scenes.
export function sceneLayout(shift: Shift, i: number, beats: readonly Beat[], card = false, landing?: SceneLanding) {
  const measured = new Map<string, Measured>();
  const boards = beats.map(({ id, subject }, b) => {
    const board = stageBoard(beats, b, card);
    if (!board) return;
    const key = JSON.stringify([board.statement, board.term, !!board.spelledOut, !!board.upper, board.values !== undefined]);
    let geometry = measured.get(key);
    if (!geometry) {
      const built = boardGeometry(shift, i, board, { route: false });
      geometry = { floor: built.floor, frame: built.frame, marks: stageMarks(built) };
      measured.set(key, geometry);
    }
    let calloutBox: Rect | undefined;
    if (subject?.callout) {
      try { ({ calloutBox } = drawBoard(shift, i, board, PALETTES.light, { subject })); }
      catch (cause) { throw new Error(`${id}: ${cause instanceof Error ? cause.message : cause}`, { cause }); }
    }
    return { board, ...geometry, calloutBox };
  });
  const shown = boards.filter(b => b !== undefined), first = shown[0];
  const marks = first ? [...first.marks].filter(([key, anchor]) =>
    shown.every(b => {
      const next = b.marks.get(key);
      return next && sameFloor(anchor.box, next.box);
    }) && (key.startsWith('zone:') ? shown.some(b => b.marks.get(key)!.blueprint !== anchor.blueprint)
      : shown.some(b => !!b.board.upper !== !!first.board.upper))) : [];
  const mark = marks.length === 1 ? marks[0][0] : undefined;
  const from = (b: (typeof shown)[number]): Pt => mark ? b.marks.get(mark)!.box : b.floor;
  const relative = (frame: Rect, at: Pt) => ({ ...frame, x: frame.x - at.x, y: frame.y - at.y });
  const extents = shown.flatMap(b => [
    relative(b.frame, from(b)),
    ...(b.calloutBox ? [relative(padded(b.calloutBox), from(b))] : []),
  ]);
  const stage = extents.length ? viewFrame(enclose(extents), LEAST) : undefined;
  const last = boards.at(-1);
  const match = landing && last && sameFloor(last.floor, landing.floor) ? landing : undefined;
  // Fit the incoming job before the cut: it can show more than the scene did.
  const landingFrame = match && last && relative(match.bounds, {
    x: match.floor.x + from(last).x - last.floor.x,
    y: match.floor.y + from(last).y - last.floor.y,
  });
  const frame = stage && landingFrame ? enclose([stage, landingFrame]) : stage;
  return {
    frame, landmark: mark !== undefined, insets: match?.insets,
    beats: boards.map(b => b && frame && { ...b, viewBox: svgViewBox({ ...frame, x: from(b).x + frame.x, y: from(b).y + frame.y }) }),
  };
}

function enclose(rects: Rect[]): Rect {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
}

function viewFrame({ x, y, w, h }: Rect, least: { w: number; h: number }): Rect {
  const width = Math.max(least.w, w), height = Math.max(least.h, h);
  return { x: x + (w - width) / 2, y: y + (h - height) / 2, w: width, h: height };
}

const padded = ({ x, y, w, h }: Rect): Rect => ({ x: x - MARGIN, y: y - MARGIN, w: w + 2 * MARGIN, h: h + 2 * MARGIN });

const svgViewBox = ({ x, y, w, h }: Rect) => [x, y, w, h].map(v => +v.toFixed(1)).join(' ');

type Geometry = ReturnType<typeof layOut>;

// Laying out and routing a board is most of the work of drawing it, and a
// scene shows one board over several beats, so each shift keeps its layouts.
// Nothing may change a layout once it is kept.
const layouts = new WeakMap<Shift, Map<string, Geometry>>();

export function boardGeometry(shift: Shift, i: number, board: SceneBoard, { small, route = true }: { small?: { w: number; h: number }; route?: boolean } = {}): Geometry {
  const key = JSON.stringify([i, board.statement, board.term, !!board.spelledOut, !!board.upper, board.values !== undefined, small, route]);
  let kept = layouts.get(shift);
  if (!kept) layouts.set(shift, kept = new Map());
  let geometry = kept.get(key);
  if (!geometry) kept.set(key, geometry = layOut(shift, i, board, small, route));
  return geometry;
}

function layOut(shift: Shift, i: number, board: SceneBoard, small: { w: number; h: number } | undefined, route: boolean) {
  const { machine, result } = shift.sceneBoard(i, board);
  const report = result.machines.at(-1)!, { analysis } = report;
  const layers = assignLayers(machine, analysis);
  // A scene after the last job names zones as that job's board does.
  const zones = shift.zones[Math.min(i, shift.length - 1)] ?? {};
  const parts = readParts(machine, analysis, result.core, [], layers, shift.chapter.layers === false, zoneLabels(zones), shift.declaredNames(i), shift.jobTitles(i));
  if (small) for (const part of parts.byId.values()) part.compactTags = true;
  const ctx = context(parts, blankPresentation(), machine.wires, board.upper ? 1 : undefined);
  // A `small` board is a picture: its floor and its frame are no larger than asked.
  ctx.floor = small;
  ctx.scene = true;
  ctx.sceneValues = board.values !== undefined;
  settle(ctx, rootOf(machine)!.id, undefined, true);
  // Routes do not change the extents of the parts and tags.
  const scene = buildScene(ctx, route ? machine.wires : []);
  const root = scene.nodes[0];
  // Show the floor and its tags, as a job's first view does; the statement
  // blocks above them are cut off unless the board is about them. A board
  // with nothing above its floor has one outline, around all of it.
  const floor = visibleFloor(root);
  const shown = board.upper ? [scene.bounds]
    : [floor, ...root.plugs.flatMap((q) => q.pill && q.tag && q.layer === 0 ? [q.pill] : [])];
  const frame = padded(enclose(shown));
  // A tag's type socket whose wire is left out would be a mark with nothing on it.
  if (route && !board.upper) {
    const framed = framedWires({ scene, frame });
    for (const part of scene.nodes) {
      const unfed = part.plugs.filter((q) => (q.socket?.kind === 'type' || q.socket?.kind === 'resultType') && !q.badge
        && !framed.some((wire) => { const end = wire.path.at(-1)!; return Math.abs(end.x - q.at.x) + Math.abs(end.y - q.at.y) < 20; }));
      if (!unfed.length) continue;
      part.plugs = part.plugs.filter((q) => !unfed.includes(q)).map((q) =>
        q.tag?.typeSocket ? { ...q, boxed: q.sort !== undefined, tag: { ...q.tag, typeSocket: false } } : q);
    }
  }
  return { machine, result, report, scene, root, floor, frame };
}

export function drawBoard(shift: Shift, i: number, board: SceneBoard, P: Palette, { subject, small }: { subject?: Subject; small?: { w: number; h: number } } = {}): BoardDrawing {
  const geometry = boardGeometry(shift, i, board, { small });
  const { machine, result, report, scene, root, floor, frame } = geometry;
  const { x, y, w, h } = frame;
  const visible = visibleScene(board, geometry, framedWires(geometry));
  const { nodes } = visible;
  const picked = subject && resolveSubject(subject, machine, visible, frame, (name) => shift.blockName(i, name));
  let markup = renderScene(visible, 1, { P, selected: null, core: result.core, canResize: () => false, halo: picked?.picked });
  if (picked) markup = classed(markup, 'scene-halo', picked.picked);
  const idle = new Set<string>();
  const values = board.values && wireValues(machine, report, result.core, exampleInputs(shift, i, board.statement, board.values), [], idle);
  const played = board.play ? overlay(board.play, scene, P, idle) : undefined;
  const shownValues = values && new Map([...values].filter(([key]) => !played?.covered(key)));
  const roomForValues = shownValues && valueRoom(scene);
  const tags = shownValues && roomForValues ? valueRuns(scene, shownValues, P, roomForValues, idle, !!played) : '';
  if (played?.folded.size) markup = classed(markup, 'scene-fold', (kind, id) => kind === 'wire' && played.folded.has(id));
  // A run brings the values with it; a still board has them all along.
  if (!played) markup += tags;
  markup = `<clipPath id="scene-frame"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath><g clip-path="url(#scene-frame)">${markup}</g>`;
  let callout = '', calloutBox: Rect | undefined;
  if (subject?.callout && picked) {
    const { taken, runs } = valueRoom(visible, undefined, true);
    const tags = roomForValues?.tags ?? [];
    let placed: ReturnType<typeof placeCallout>;
    for (const target of picked.targets) {
      const { contact } = target, hit = target.box!;
      // A blueprint's sheet is a background for the things drawn inside it.
      const backgrounds = new Set(nodes.flatMap(({ sheet }) => sheet && contains(sheet, hit) ? [sheet] : []));
      const obstacles = [...taken.filter(box => !backgrounds.has(box)), ...tags, ...outlines(nodes, backgrounds).flatMap(edge => outside(edge, hit))]
        .flatMap(box => box.x === hit.x && box.y === hit.y && box.w === hit.w && box.h === hit.h ? [] : clipped(box, frame));
      const contactRuns: Rect[] = [];
      for (const { source, level, lane, box } of runs) {
        const touches = contact && source === contact.source && level === contact.level
          && lane === (level ? contact.at.y : contact.at.x) && contains(box, hit);
        (touches ? contactRuns : obstacles).push(...clipped(box, frame));
      }
      // The arrow reaches into the board across its outer edge; the card stays off it.
      const edge = edges(root).flatMap(e => clipped(e, frame));
      placed = placeCallout(subject.callout, target, obstacles, frame, contactRuns, edge);
      if (placed) break;
    }
    if (!placed) throw new Error(`subject.callout ${subject.at}: no clear placement`);
    calloutBox = placed.box;
    callout = drawCallout(subject.at, placed, P);
  }
  const paddedFrame = calloutBox ? enclose([frame, padded(calloutBox)]) : frame;
  return { floor, callout, calloutBox, animation: played ? played.markup + tags : '', viewBox: svgViewBox(viewFrame(paddedFrame, small ? { w: 0, h: 0 } : LEAST)), markup };
}

// A wire that would run out of the frame is left out whole.
function framedWires({ scene, frame: { x, y, w, h } }: Pick<Geometry, 'scene' | 'frame'>) {
  return scene.wires.filter((wire) => wire.path.every((p) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h));
}

// A statement block goes whole, or its outlet would peek in at the top.
function visibleScene(board: SceneBoard, { scene, root, floor }: Geometry, framed: Scene['wires']): Scene {
  const nodes = board.upper ? scene.nodes : scene.nodes.filter((v) => v === root || v.y + v.h > floor.y);
  return { ...scene, nodes, wires: board.upper ? scene.wires : framed };
}

// What a subject points at, without drawing the board. Only a zone entry is
// found on the pipes, so the board is routed only for one.
export function subjectTargets(shift: Shift, i: number, board: SceneBoard, subject: Subject) {
  const geometry = boardGeometry(shift, i, board, { route: subject.at.includes('@zone:') });
  const visible = visibleScene(board, geometry, framedWires(geometry));
  return resolveSubject(subject, geometry.machine, visible, geometry.frame, (name) => shift.blockName(i, name)).targets;
}

// The drawn edges of the zones and their layers inside the board, and of the
// sheets the target sits on: a callout and its arrow cross none of them.
function outlines(nodes: readonly Part[], backgrounds: ReadonlySet<Rect>): Rect[] {
  return nodes.flatMap((v, i) => [
    ...(v.shape !== 'block' ? [...i ? [v] : [], ...v.floor ? [v.floor] : [], ...v.islands, ...v.steps ?? []] : []),
    ...(v.sheet && backgrounds.has(v.sheet) ? [v.sheet] : []),
  ].flatMap(r => edges(r)));
}

const edges = ({ x, y, w, h }: Rect, half = 1.5): Rect[] => [
  { x: x - half, y: y - half, w: w + 2 * half, h: 2 * half }, { x: x - half, y: y + h - half, w: w + 2 * half, h: 2 * half },
  { x: x - half, y: y - half, w: 2 * half, h: h + 2 * half }, { x: x + w - half, y: y - half, w: 2 * half, h: h + 2 * half }];

// What is left of an edge where the target is drawn over it.
function outside(edge: Rect, hit: Rect): Rect[] {
  if (!clipped(edge, hit).length) return [edge];
  const level = edge.w > edge.h;
  const [at, size] = level ? ['x', 'w'] as const : ['y', 'h'] as const;
  const before = hit[at] - edge[at], after = edge[at] + edge[size] - (hit[at] + hit[size]);
  return [...before > 0 ? [{ ...edge, [size]: before }] : [], ...after > 0 ? [{ ...edge, [at]: hit[at] + hit[size], [size]: after }] : []];
}

function clipped(a: Rect, b: Rect): Rect[] {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? [{ x, y, w, h }] : [];
}

const contains = (a: Rect, b: Rect) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

// Adds a class to the picked elements the renderer drew, so nothing moves.
const classed = (markup: string, name: string, picked: (kind: string, id: string) => boolean) => markup.replace(
  /data-(node|socket|outlet|wire)="([^"]*)" class="([^"]*)"/g,
  (all, kind, id, classes) => !picked(kind, id) ? all : `data-${kind}="${id}" class="${classes} ${name}"`);
