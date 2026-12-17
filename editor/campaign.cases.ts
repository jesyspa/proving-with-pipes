import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { Core } from '../core/checker.ts';
import { spine } from '../core/terms.ts';
import { behaviorGoal, proofReading } from '../campaign/behavior-goals.mjs';
import { zoneLabels } from '../campaign/container-implementations.mjs';
import { curriculum } from '../campaign/curriculum.mjs';
import { leanAccepts } from '../core/lean-batch.ts';
import { checkLean } from '../core/run-lean.ts';
import { parseManifest } from '../campaign/schema.mjs';
import { readChapter, readManifest } from '../campaign/read.mjs';
import { chapterProgram, goldenDir, goldens } from '../test-support/lean-goldens.ts';
import { nightlyTest } from '../test-support/nightly.ts';
import { blankPresentation } from './app/board.ts';
import type { Rect } from './app/board.ts';
import { MAX_SCALE, PRESET } from './app/camera.ts';
import { arrange, context, findSpot, GRID, hasRoom, inside, K, KINK_REACH, layerOfPart, layerRect, numberControls, passesThrough, tagAnchor, tagLabel, tagOutline, textW } from './app/canvas/geometry.ts';
import { readParts } from './app/canvas/parts.ts';
import { drawSheet, renderScene, tagTextPlace, valueRoom, valueTag, portValueTags } from './app/canvas/render.ts';
import { addPortControl, buildControls, dotCenter, plugOf, stepsOf, wireUnit } from './app/canvas/scene.ts';
import type { Part, Plug, Scene } from './app/canvas/scene.ts';
import { remember, trackConflict, wireWidth } from './app/canvas/routing.ts';
import { PALETTES } from './app/canvas/theme.ts';
import { deferredGame, shiftFixtures } from './app/game-fixture.ts';
import { inline } from './app/interact/dialog.ts';
import { paletteItems } from './app/interact/palette.ts';
import { placementOutcome, placementWash } from './app/interact/placement.ts';
import type { View } from './app/view.ts';
import { assignLayers, layerOf } from './app/layers.ts';
import { boardGeometry, drawBoard, stageBoard } from './app/scenes/draw.ts';
import { shownName } from '../core/notation.ts';
import { portKey, rootOf, samePort } from './graph.ts';
import { exampleInputs, wireValues } from './values.ts';
import { addBlock, addWire, freshName } from './edit.ts';
import { Shift, startMachine } from './level.ts';
import { nextJobHint, starterParts } from './job-hint.ts';

test('manifest validation identifies the bad entry before fetching chapters', () => {
  assert.throws(() => parseManifest({ title: 'Shifts', intro: 'Start here', chapters: ['../other.json'] }), /campaign\.json\.chapters\[0\].*relative/);
});

// Campaign text takes `code` and nothing else, so a backtick left after
// rendering is one the player sees.
test('every campaign text pairs its backticks', () => {
  const shown = new Set(['title', 'intro', 'outro', 'leanNote', 'text', 'exampleLabels']);
  const bad: string[] = [];
  const walk = (value: unknown, at: string, key: string) => {
    if (typeof value === 'string') {
      if (shown.has(key) && inline(value).includes('`')) bad.push(at);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`, Array.isArray(value) ? key : k);
    }
  };
  for (const file of readdirSync(new URL('../campaign/', import.meta.url), { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.json') || file.startsWith('fixtures')) continue;
    const chapter = JSON.parse(readFileSync(new URL(`../campaign/${file}`, import.meta.url), 'utf8'));
    walk(chapter, file, '');
    for (const { id } of chapter.levels ?? []) {
      for (const goal of [behaviorGoal(chapter.id, id), proofReading(chapter.id, id)]) walk(goal, `${file}.${id}.goal`, 'text');
    }
  }
  assert.deepEqual(bad, []);
});

test('each campaign chapter has a Lean golden and none are left over', () => {
  const files = readdirSync(goldenDir, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.lean'));
  assert.deepEqual(files.sort(), goldens.map(({ name }) => name).sort());
});

for (const { chapter, name } of goldens) {
  test(`${chapter}: exported reference solutions match ${name}`, () => {
    const program = chapterProgram(chapter);
    assert.equal(program, readFileSync(join(goldenDir, name), 'utf8'),
      `${name}: review the export change before updating with node test-support/lean-goldens.ts --update`);
    if (checkLean) leanAccepts(program, { warnings: true });
  });
}

test('a type inferred by peeling a sum carries no leftover + 0', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  const i = shift.index.get('even_add')!;
  const machine = shift.machine(i);
  const arm = machine.nodes.find((n) => n.kind === 'arm' && n.ctor === 'Even.step')!.id;
  const [self] = addBlock(machine, { kind: 'self' }, arm), [step] = addBlock(machine, { kind: 'const', name: 'Even.step' }, arm);
  addWire(machine, { node: self, port: { kind: 'out' } }, { node: step, port: { kind: 'arg', index: 1 } });
  addWire(machine, { node: step, port: { kind: 'out' } }, { node: arm, port: { kind: 'result' } });
  const { analysis } = shift.check(i, machine).machines.at(-1)!;
  assert.equal(analysis.metas.show(analysis.sockets.get(self)![3].expected!).replaceAll('\u00a0', ' '), 'Even k');
});

test('a block keeps the types its output tells while a Build feeding it has no function', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  const i = shift.index.get('map')!;
  const machine = shift.machine(i);
  const front = machine.nodes.find((n) => n.kind === 'const' && n.name === 'List.cons' && !n.locked)!;
  assert.ok(front.kind === 'const');
  const [build] = addBlock(machine, { kind: 'build' }, front.zone);
  addWire(machine, { node: build, port: { kind: 'out' } }, { node: front.id, port: { kind: 'arg', index: 1 } });
  const { analysis } = shift.check(i, machine).machines.at(-1)!;
  assert.equal(analysis.metas.show(analysis.outlets.get(front.id)![0].type!).replaceAll('\u00a0', ' '), 'List β');
});

test('+1 on a written number reads as a number', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  const i = shift.index.get('even_four')!;
  const machine = shift.machine(i);
  const root = machine.nodes.find((n) => n.kind === 'machine')!.id;
  const [step] = addBlock(machine, { kind: 'const', name: 'Even.step' }, root);
  addWire(machine, { node: step, port: { kind: 'out' } }, { node: root, port: { kind: 'result' } });
  const { analysis } = shift.check(i, machine).machines.at(-1)!;
  assert.equal(analysis.metas.show(analysis.sockets.get(step)![1].expected!).replaceAll('\u00a0', ' '), 'Even 2');
});

test('a new input does not take the name an ∃ binds', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  assert.equal(freshName(shift.machine(shift.index.get('not_exists')!)), 'y');
  assert.equal(freshName(shift.machine(shift.index.get('forall_trans')!)), 'x');
});

test('a “same” with no value wired reads as the claim it proves', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  const i = shift.index.get('two_plus_two')!;
  const machine = shift.machine(i);
  const same = machine.nodes.find((n) => n.kind === 'const' && n.name === 'Eq.refl')!.id;
  const { analysis } = shift.check(i, machine).machines.at(-1)!;
  assert.equal(analysis.metas.show(analysis.outlets.get(same)![0].type!), '2 + 2 = 4');
});

// The outside plugs carry a whole function or function type, not a label for
// the body. Keep the typed result socket inside the bottom of the zone.
function checkSidePorts(scene: Scene, core: Core, ...nodes: Part[]) {
  const scale = nodes.some(v => v.sheet) ? MAX_SCALE : 1;
  const svg = renderScene({ ...scene, nodes, wires: [] }, scale, { P: PALETTES.light, selected: null, core });
  const plugs = new Map([...svg.matchAll(/<g data-(?:outlet|socket)="([^"]+)"[^>]*>(.*?)<\/g>/gs)].map(([, key, body]) => [key, body]));
  const label = /<text\b|signature-type-socket/;
  for (const part of nodes) {
    const build = part.kind === 'build', edge = part.sheet ?? part;
    const ports = part.plugs.filter(q => build ? q.socket?.kind === 'fn' : q.outlet?.kind === 'out');
    assert.deepEqual(ports.map(q => q.side), [build ? 'left' : 'right'], part.kind);
    const [{ at, pill, text, boxed }] = ports;
    assert.ok(pill && !text && !boxed, part.kind);
    assert.ok(build ? at.x < edge.x : at.x > edge.x + edge.w, part.kind);
    if (!build) assert.ok(Math.abs(pill.x - edge.x - edge.w) < 1e-6, 'output touches the right edge');
    const drawn = plugs.get(`${part.id}|${build ? 'fn' : 'out'}`);
    assert.ok(drawn, part.kind);
    assert.doesNotMatch(drawn, label, part.kind);
    if (part.shape === 'zone') assert.match(plugs.get(`${part.id}|result`)!, /<text\b/, part.kind);
  }
}

// Solution and Hint must not demonstrate a λ zone when the job offers only
// block blueprints, even when two inputs must be abstracted together.
test('a two-input block blueprint solves its job and keeps its output bare at high zoom', () => {
  const shift = new Shift({ id: 'block_blueprint', title: 'Block blueprint', intro: '', levels: [{
    id: 'pair_proof', title: 'Pair a proof', kind: 'theorem', statement: ': True → True → True ∧ True',
    solution: 'fun a b => And.intro a b', allows: { constants: ['And.intro'], blueprint: true, lambda: false },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  game.load(game.referenceBoard(game.machine));
  assert.ok(game.solved);
  const scene = game.scene.full!;
  const block = scene.nodes.find(v => v.sheet && v.node.kind === 'const' && v.node.blueprint?.abstract.length === 2)!;
  assert.ok(block);
  checkSidePorts(scene, game.result.core, block);
});

test('a Π zone has a bare output on the right', () => {
  const shift = new Shift({ id: 'pi_zone', title: 'Π zone', intro: '', levels: [{
    id: 'reflexive', title: 'Reflexivity', kind: 'theorem', statement: ': ∀ (n : Nat), n = n',
    solution: 'fun n => Eq.refl n', allows: { constants: [] },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const scene = game.scene.full!;
  const pi = scene.nodes.find(v => v.kind === 'pi')!;
  assert.ok(pi);
  checkSidePorts(scene, game.result.core, pi);
});

// A plain zone's port tags are its border's openings, where the same value has
// a pipe on both sides: a tag standing inside the wall reads as floating, and a
// dot on a stub beyond it as a stray one.
test('a plain zone centres its port tags on its border, one for both sides of a port', () => {
  const shift = new Shift({ id: 'zone_ports', title: 'Zone ports', intro: '', levels: [{
    id: 'increment', title: 'Increment', kind: 'def', statement: '(n : Nat) : Nat',
    solution: '(fun x => Nat.succ x) n', allows: { constants: ['Nat.succ'], lambda: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  game.load(game.referenceBoard(game.machine));
  const zone = game.scene.full!.nodes.find(v => v.kind === 'lambda')!;
  const [input, gap, result, out] = [
    zone.plugs.find(q => q.outlet?.kind === 'port')!, zone.plugs.find(q => q.socket?.kind === 'gap')!,
    zone.plugs.find(q => q.key === 'result')!, zone.plugs.find(q => q.outlet?.kind === 'out')!,
  ];
  for (const [inside, outside, wall] of [[input, gap, zone.y], [result, out, zone.y + zone.h]] as const) {
    assert.deepEqual(outside.pill, inside.pill);
    assert.ok(Math.abs(inside.pill!.y + inside.pill!.h / 2 - wall) < 1e-6);
    assert.deepEqual([inside.at.y, outside.at.y].sort((a, b) => a - b), [inside.pill!.y, inside.pill!.y + inside.pill!.h]);
  }
});

// A blueprint's input is a parameter inside it, and its result leaves as part of
// the function from its side port: no pipe meets either tag from outside, so
// both stand inside the frame against its edge, like the board's own ports.
test('a blueprint keeps its port tags inside its frame', () => {
  const shift = new Shift({ id: 'blueprint_ports', title: 'Blueprint ports', intro: '', levels: [{
    id: 'twice', title: 'Twice', kind: 'def', statement: '(n : Nat) : Nat',
    solution: 'let f := fun x => Nat.add x x; f n', allows: { constants: ['Nat.add'], blueprint: true, lambda: true, build: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  game.load(game.referenceBoard(game.machine));
  const zone = game.scene.full!.nodes.find(v => v.kind === 'lambda' && v.blueprint)!;
  const tags = zone.plugs.filter(q => q.tag && q.pill && (q.outlet?.kind === 'port' || q.key === 'result'));
  assert.equal(tags.length, 2);
  for (const q of tags) assert.ok(q.pill!.y >= zone.y - 1e-6 && q.pill!.y + q.pill!.h <= zone.y + zone.h + 1e-6, `a ${q.key} tag crosses the frame`);
});

// A blueprint's folded corner is a second cue beside its colour. The fold
// stays inside the sheet's margin, so that its crease never runs along the
// border of the zone it is a blueprint of.
test('a blueprint sheet folds its corner clear of the zone border', () => {
  const shift = new Shift({ id: 'blueprint_fold', title: 'Blueprint fold', intro: '', levels: [{
    id: 'twice', title: 'Twice', kind: 'def', statement: '(n : Nat) : Nat',
    solution: 'let f := fun x => Nat.add x x; f n', allows: { constants: ['Nat.add'], blueprint: true, lambda: true, build: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  game.load(game.referenceBoard(game.machine));
  const zone = game.scene.full!.nodes.find(v => v.kind === 'lambda' && v.blueprint)!;
  const crease = drawSheet(zone, { P: PALETTES.light, selected: null }).match(/<path d="M([\d.]+) ([\d.]+)V([\d.]+)H([\d.]+)" fill="none"/);
  assert.ok(crease, 'the sheet draws a fold');
  const [left, top, bottom, right] = crease.slice(1).map(Number);
  const sheet = zone.sheet!, inner = { x: zone.x + zone.w, y: zone.y };
  assert.ok(Math.abs(top - sheet.y) < 0.1 && Math.abs(right - sheet.x - sheet.w) < 0.1, 'the fold is at the top right corner');
  assert.ok(inner.y - bottom >= 4 * zone.unit && left - inner.x >= 4 * zone.unit, 'the crease keeps clear of the zone border');
});

// A port tag past the end of its frame sticks out, and the frame's edge then
// reads as a pipe. Every frame holds its rows of tags with a margin to spare.
function checkTagRoom(scene: Scene, where: string) {
  for (const v of (scene.full ?? scene).nodes) {
    for (const q of v.plugs) {
      if (q.pill && !q.badge && (q.side === 'top' || q.side === 'bottom')) {
        // Both sides of a pass-through tag use its inside plug's column.
        // A pipe never relocates its dot into the label to hide a jog.
        const inside = v.plugs.find(p => p !== q && p.tag && p.pill?.x === q.pill!.x && p.pill?.y === q.pill!.y);
        const u = q.unit ?? 1;
        const dock = inside?.at.x ?? q.pill.x + u * tagAnchor({ x: 0, y: 0, w: q.pill.w / u, h: K.PILL }, q.side, q.boxed).x;
        const dot = dotCenter(q), edge = q.pill.y + (q.side === 'bottom' ? q.pill.h : 0);
        assert.ok(Math.abs(dot.x - dock) < 1e-6 && Math.abs(q.at.x - dock) < 1e-6 && Math.abs(q.at.y - edge) < 1e-6,
          `${where}: ${v.id}/${q.key} slips off its tag's dock`);
      }
      if (v.shape !== 'zone' || !q.tag || !q.pill) continue;
      const frame = q.layer === 0 && v.banded && v.floor ? v.floor : v;
      const room = Math.min(q.pill.x - frame.x, frame.x + frame.w - q.pill.x - q.pill.w) / v.unit;
      assert.ok(room > K.TAG_MARGIN - 0.01, `${where}: a ${v.kind} leaves a port tag ${room.toFixed(1)} inside its frame`);
    }
  }
}

test('a floor widens to hold the inputs that stand over Builds beside a blueprint', () => {
  const shift = new Shift({ id: 'wide_row', title: 'Wide row', intro: '', layers: false, levels: [{
    id: 'sum', title: 'Sum', kind: 'def', statement: '(a b c : Nat) : Nat',
    solution: 'let f := fun x => Nat.add x x; Nat.add (f b) (Nat.add a c)',
    allows: { constants: ['Nat.add'], blueprint: true, lambda: true, build: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  checkTagRoom(game.scene, 'opening');
  checkTagText(game.scene, 'opening');
  game.load(game.referenceBoard(game.machine));
  checkTagRoom(game.scene, 'solved');
});

// A tag's label stays inside its tag, with room between its ink and the
// outline: a descender or bracket that meets the outline reads as cut off,
// most of all against the dark edge of the board. The ink runs from bracket
// tops to descenders in the font that draws tags; the renderer places the label
// with the same measure, so this holds in the browser without one.
const INK_GAP = 1.5;
function checkTagText(scene: Scene, where: string) {
  for (const v of (scene.full ?? scene).nodes) {
    for (const q of v.plugs) {
      if (!q.pill || q.badge || !q.text) continue;
      const k = (q.unit ?? 1) * v.unit, pill = { x: 0, y: 0, w: q.pill.w / k, h: q.pill.h / k };
      const room = tagLabel(pill, !!q.boxed), { text, ink } = tagTextPlace(q, room);
      if (!text) continue;
      const edge = 1.8 / 2 + INK_GAP;
      assert.ok(ink.y >= edge - 1e-6 && ink.y + ink.h <= pill.h - edge + 1e-6,
        `${where}: ${v.id}/${q.key} label reaches ${Math.min(ink.y, pill.h - ink.y - ink.h).toFixed(2)} from its tag's top or bottom`);
      assert.ok(ink.x >= room.x - 1e-6 && ink.x + ink.w <= room.x + room.w + 1e-6, `${where}: ${v.id}/${q.key} label runs past its tag's ends`);
    }
  }
}

type LayoutGame = ReturnType<typeof deferredGame>;
type BoardItem = { box: Rect; owner: Part; name: string };
const touches = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.05
  && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.05;

// Keep the work legible: a box, port tag, control or value cannot hide other
// work. A wire may meet its own port and carry a badge on its own run.
function checkBoardItems(scene: Scene, where: string, controls: BoardItem[] = []) {
  const clear = (a: { box: Rect; name: string }, b: { box: Rect; name: string }) =>
    assert.ok(!touches(a.box, b.box), `${where}: ${a.name} covers ${b.name}`);
  const bodies = scene.nodes.filter(v => v.shape === 'block').flatMap(owner =>
    [owner, ...stepsOf(owner).map(s => s.box)].map(box => ({ box, owner, name: `${owner.id} block` })));
  const tags = scene.nodes.flatMap(owner => owner.plugs.flatMap(plug => plug.pill
    ? [{ box: plug.pill, owner, name: `${owner.id}/${plug.key} tag` }] : []));
  const titles = scene.nodes.flatMap(owner => {
    if (owner.shape === 'block' || owner.kind === 'machine' || owner.kind === 'arm' || !owner.title) return [];
    const { x, y, unit } = owner, h = K.NAME_FONT * unit;
    return [{ box: { x: x + K.TITLE_INSET * unit, y: y + (K.TITLE * unit - h) / 2,
      w: textW(owner.title, K.NAME_FONT) * unit, h }, owner, name: `${owner.id} title` }];
  });
  const items = [...bodies, ...tags, ...controls, ...titles];
  for (const [i, a] of items.entries()) for (const b of items.slice(i + 1)) {
    // Higher-layer tags can be part of their own block's stepped silhouette,
    // and two sides of a pass-through port share one tag by design.
    if (a.owner !== b.owner || controls.includes(b) || titles.includes(b)) clear(a, b);
  }
  return { items, clear };
}

// A pipe that drops from an outlet to an inlet below it and steps sideways by
// up to KINK_REACH reads as a kink, not a route. Its ends line up unless
// neither can slide: a block slides with its other pipes only if none of them
// runs straight and it would keep a half gap from every other part, and a
// zone's input tag only if it stays clear of the tags beside it, the zone's
// title and add-port control, and the ends of its rail or step. Results and
// zone outlets stay put.
function checkStraightPipes(scene: Scene, where: string, fresh = true) {
  const full = scene.full ?? scene;
  // From the board's pipes, routed or not.
  const ends = full.ctx.links.flatMap(wire => {
    const from = full.byId.get(wire.from.node), to = full.byId.get(wire.to.node);
    const a = plugOf(from, 'outlet', portKey(wire.from.port)), b = plugOf(to, 'socket', portKey(wire.to.port));
    // Within one zone: a pipe into a nested zone crosses its border where it can.
    const zone = wire.from.port.kind === 'port' ? from?.id : from?.holder;
    const into = wire.to.port.kind === 'result' || wire.to.node === zone ? to?.id : to?.holder;
    return from && to && a && b && zone === into && a.side === 'bottom' && b.side === 'top' && b.at.y > a.at.y ? [{ wire, from, to, a, b }] : [];
  });
  const straight = (q: Plug) => ends.some(e => (e.a === q || e.b === q) && Math.abs(e.a.at.x - e.b.at.x) < 1e-6);
  const shapes = (v: Part) => [v, ...v.plugs.flatMap(q => q.pill ? [q.pill] : [])];
  // What a block keeps clear in its row: its outline with all its tags and side ports.
  const bound = (v: Part) => {
    const rs = [...shapes(v), ...v.plugs.flatMap(q => !q.pill && (q.side === 'left' || q.side === 'right')
      ? [{ x: q.side === 'left' ? q.at.x - K.FN_TAG * v.unit : q.at.x, y: q.at.y, w: K.FN_TAG * v.unit, h: 0 }] : [])];
    const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y));
    return { x, y, w: Math.max(...rs.map(r => r.x + r.w)) - x, h: Math.max(...rs.map(r => r.y + r.h)) - y };
  };
  const within = (v: Part, up: Part) => { for (let h = v.holder; h !== undefined; h = full.byId.get(h)?.holder) if (h === up.id) return true; return false; };
  const slides = (v: Part, q: Plug, dx: number) => {
    if (v.shape === 'block') {
      if (v.plugs.some(straight)) return false;
      const moved = shapes(v).map(r => ({ ...r, x: r.x + dx })), up = full.byId.get(v.holder!);
      if (up && (moved[0].x < up.x || moved[0].x + moved[0].w > up.x + up.w)) return false;
      if (full.nodes.some(o => o !== v && !within(v, o) && !within(o, v) && o.shape !== 'zone' && shapes(o).some(r => moved.some(m => touches(m, r))))) return false;
      const gap = K.GAPX / 2 * v.unit, b = bound(v), spaced = { x: b.x + dx - gap, y: b.y, w: b.w + 2 * gap, h: b.h };
      return !full.nodes.some(o => o !== v && o.holder === v.holder && o.shape !== 'zone' && touches(spaced, bound(o)));
    }
    // A zone's input tag, with the type box on its end.
    const tag = q.outlet?.kind === 'port' ? q : q.socket?.kind === 'type' ? v.plugs.find(t => t.outlet?.kind === 'port' && t.pill && inside(t.pill, q.at)) : undefined;
    if (!tag?.pill) return false;
    const box = v.plugs.find(t => t.socket?.kind === 'type' && inside(tag.pill!, t.at));
    if ([tag, box].some(t => t && t !== q && straight(t))) return false;
    const u = tag.unit ?? 1, moved = { ...tag.pill, x: tag.pill.x + dx - 3 * u, w: tag.pill.w + 6 * u };
    const title = v.title && v.kind !== 'arm' && v.kind !== 'machine'
      ? [{ x: v.x, y: v.y, w: (2 * K.TITLE_INSET + textW(v.title, K.NAME_FONT)) * v.unit, h: K.TITLE * v.unit }] : [];
    const fixed = [...(v.chip ? [v.chip] : []), ...title, ...[addPortControl(v)].filter(r => r !== undefined)];
    // On a step, it keeps half a margin from the step's left end.
    const step = v.steps?.find(r => touches(r, tag.pill!) && r.y <= tag.pill!.y && tag.pill!.y < r.y + r.h);
    const end = step ? { x: step.x + K.PAD * u / 2, w: step.w - K.PAD * u / 2 } : v;
    if (moved.x + 3 * u < end.x || moved.x + moved.w - 3 * u > end.x + end.w) return false;
    if (fixed.some(r => touches(moved, r) && r.y < moved.y + moved.h && moved.y < r.y + r.h)) return false;
    return !v.plugs.some(t => t.pill && t !== tag && Math.abs(t.pill.y - tag.pill!.y) < 1e-6 && touches(moved, t.pill));
  };
  for (const { wire, from, to, a, b } of ends) {
    const dx = b.at.x - a.at.x, reach = KINK_REACH * Math.max(a.unit ?? 1, b.unit ?? 1);
    // A pipe that must go round a part between its ends has no straight lane.
    const lane = (x: number) => ({ x: x - 1, y: a.at.y, w: 2, h: b.at.y - a.at.y });
    const between = (r: Rect) => full.nodes.some(o => o !== from && o !== to && !within(from, o) && !within(to, o) && touches(r, o));
    // An arm's one input that feeds its own result stands over it, whatever the
    // distance: the result follows the tag that the title pushed aside, so a
    // sideways run between the two reads as an avoidable jog. Past the reach,
    // other pipes are routes the board needs, and only on a fresh board.
    if (Math.abs(dx) > reach) {
      const arm = fresh && from === to && from.kind === 'arm' && wire.to.port.kind === 'result';
      assert.ok(!arm, `${where}: ${wire.id} steps ${Math.abs(dx).toFixed(2)} sideways between an arm's input and its result`);
      continue;
    }
    if (Math.abs(dx) < 1e-6) continue;
    if (between(lane(a.at.x)) && between(lane(b.at.x))) continue;
    assert.ok(!slides(from, a, dx) && !slides(to, b, -dx), `${where}: ${wire.id} steps ${Math.abs(dx).toFixed(2)} sideways where its ends could line up`);
  }
}

// The supplied block's own tags rise above its top: they are no obstacle to the
// input that feeds it, which slides over the free lane to drop straight in.
test('a floor input slides to the supplied block it feeds, past the block\'s own tags', () => {
  const shift = new Shift(readChapter('lists_and_trees.json'));
  const game = deferredGame([shift]);
  game.open(0, shift.index.get('two_list')!, true);
  const scene = game.scene.full!, root = rootOf(game.machine)!.id;
  const feeds = scene.ctx.links.filter(l => l.from.node === root && l.from.port.kind === 'port' && l.to.node !== root);
  assert.equal(feeds.length, 1);
  const [{ from, to }] = feeds;
  const a = plugOf(scene.byId.get(from.node), 'outlet', portKey(from.port))!, b = plugOf(scene.byId.get(to.node), 'socket', portKey(to.port))!;
  assert.ok(Math.abs(a.at.x - b.at.x) < 1e-6);
});

// A floor input that feeds only the result of one of a Match's arms stands beside
// the Match, outside its frame, wherever the order of the inputs allows: before
// every input the board takes directly on its left, after them on its right, on
// the side of the arm it feeds. Its pipe then drops past the Match and turns in
// once, instead of winding through the gutter between the arms.
function checkFlankedInputs(game: LayoutGame, where: string) {
  const scene = game.scene.full ?? game.scene, root = rootOf(game.machine)!.id, board = scene.byId.get(root)!;
  const holders = scene.nodes.filter(v => v.holder === root && v.shape !== 'block');
  if (holders.length !== 1) return;
  const [holder] = holders, middle = holder.x + holder.w / 2;
  const links = scene.ctx.links.filter(l => l.from.node === root && l.from.port.kind === 'port' && l.to.port.kind !== 'type' && l.to.port.kind !== 'resultType');
  const nested = (l: typeof links[number]) => l.to.node !== root && (l.to.port.kind === 'result' || scene.byId.get(l.to.node)?.holder !== root);
  const keys = board.plugs.filter(q => q.outlet?.kind === 'port' && q.pill).toSorted((p, q) => p.at.x - q.at.x).map(q => q.key);
  const used = (key: string) => links.filter(l => portKey(l.from.port) === key);
  const direct = keys.flatMap((key, i) => used(key).some(l => !nested(l)) ? [i] : []);
  if (!direct.length) return;
  for (const [i, key] of keys.entries()) {
    const uses = used(key);
    if (!uses.length || !uses.every(l => l.to.port.kind === 'result' && nested(l))) continue;
    // A drawn pipe into its type box holds the tag in that pipe's column; a type
    // folded into the tag draws none.
    if (scene.ctx.links.some(l => l.to.node === root && l.to.port.kind === 'type' && scene.byId.has(l.from.node) && portKey({ kind: 'port', port: l.to.port.port }) === key)) continue;
    const left = i < direct[0], right = i > direct.at(-1)!;
    for (const l of uses) {
      const arm = scene.byId.get(l.to.node)!;
      if (!(left && arm.x + arm.w / 2 < middle) && !(right && arm.x + arm.w / 2 > middle)) continue;
      const { path } = scene.wires.find(w => w.wire.id === l.id)!;
      assert.ok(path.length - 2 <= 2, `${where}: ${l.id} winds with ${path.length - 2} bends, where it could drop beside the Match`);
    }
  }
}

function checkBoardClear(game: LayoutGame, where: string, route = true, requiredBadge?: string) {
  if (route) game.refineRoutes();
  const scene = game.scene.full ?? game.scene;
  const controls = scene.nodes.flatMap(owner => {
    const build = game.buildSteps(owner.id) && buildControls(owner), add = game.canAddPort(owner.id) && addPortControl(owner);
    const boxes = [...(game.numberSteps(owner.id) ? numberControls(owner, owner.unit) : []),
      ...(build ? [build.more, ...(build.less ? [build.less] : [])] : []), ...(add ? [add] : [])];
    return boxes.map(box => ({ box, owner, name: `${owner.id} control` }));
  });
  const { items, clear } = checkBoardItems(scene, where, controls);
  if (!route) return;
  const tracks: ReturnType<typeof remember> = [];
  for (const { wire, path, info } of scene.wires) {
    const a = plugOf(scene.byId.get(wire.from.node), 'outlet', portKey(wire.from.port))!;
    const b = plugOf(scene.byId.get(wire.to.node), 'socket', portKey(wire.to.port))!;
    const width = wireWidth(info.carries) * wireUnit(a, b);
    const rad = (width + (a.spread ?? 0)) / 2;
    // Two outlets can cross with a hop, but touching runs read as one value.
    const runs = remember(path, width, a);
    for (const p of runs) assert.ok(!tracks.some(q => trackConflict(p, q)), `${where}: ${wire.id} touches another outlet's pipe`);
    tracks.push(...runs);
    for (const [i, q] of path.slice(1).entries()) {
      const p = path[i];
      const run = { name: `${wire.id} pipe`, box: { x: Math.min(p.x, q.x) - rad, y: Math.min(p.y, q.y) - rad,
        w: Math.abs(p.x - q.x) + 2 * rad, h: Math.abs(p.y - q.y) + 2 * rad } };
      for (const item of items) if (controls.includes(item) || item.owner.id !== wire.from.node && item.owner.id !== wire.to.node) clear(run, item);
    }
  }
  const { machine, result, shift, i } = game;
  for (const row of game.job.values ?? []) {
    const inputs = exampleInputs(shift, i, game.job.statement, row);
    const values = wireValues(machine, result.machines.at(-1)!, result.core, inputs, []);
    const room = valueRoom(scene);
    portValueTags(game.scene, values, PALETTES.light, room);
    const sources: (string | undefined)[] = room.tags.map(() => undefined);
    for (const wire of scene.wires) {
      const value = values.get(wire.wire.id);
      const markup = value === undefined ? '' : valueTag(wire, game.scene, value, PALETTES.light, room);
      if (wire.wire.id === requiredBadge) assert.ok(markup, `${where}: the input pipe lost its value badge`);
      if (markup) sources.push(`${wire.wire.from.node}|${portKey(wire.wire.from.port)}`);
    }
    for (const [i, box] of room.tags.entries()) {
      const badge = { box, name: `value badge ${i}` };
      for (const item of items) clear(badge, item);
      for (const [j, box] of room.tags.slice(i + 1).entries()) clear(badge, { box, name: `value badge ${i + j + 1}` });
      for (const run of room.runs) if (run.source !== sources[i]) clear(badge, { box: run.box, name: `${run.source} pipe` });
    }
  }
}

// Blocks placed by hand rarely line up to the pixel. Connecting them moves a
// block sideways, with what is piped straight to it, so that a pipe whose ends
// nearly line up runs straight; a pipe that steps further is a route and
// moves nothing.
test('connecting two nearly aligned blocks straightens the pipe between them', () => {
  const shift = new Shift({ id: 'aligned', title: 'Aligned', intro: '', levels: [{
    id: 'twice', title: 'Twice', kind: 'def', statement: '(n : Nat) : Nat',
    solution: 'Nat.succ (Nat.succ n)', allows: { constants: ['Nat.succ'] },
  }] });
  const place = (game: LayoutGame, at: { x: number; y: number }) => {
    const root = rootOf(game.machine)!;
    return game.exactLanding({ kind: 'const', name: 'Nat.succ' }, { zone: root.id, layer: 0 }).commit({ kind: 'click', at }).id!;
  };
  const ends = (game: LayoutGame, upper: string, lower: string) => {
    const scene = game.scene.full!;
    return [plugOf(scene.byId.get(upper), 'outlet', 'out')!.at.x, plugOf(scene.byId.get(lower), 'socket', 'arg:0')!.at.x];
  };
  for (const [offset, straight] of [[7, true], [-5, true], [40, false]] as const) {
    const game = deferredGame([shift]);
    game.open(0, 0, true);
    const floor = game.scene.full!.byId.get(rootOf(game.machine)!.id)!.floor!;
    const x = floor.x + floor.w / 3, y = floor.y + floor.h / 3;
    const upper = place(game, { x, y }), lower = place(game, { x: x + offset, y: y + 120 });
    const [a, b] = ends(game, upper, lower);
    assert.ok(Math.abs(a - b) > 1e-6, 'the fixture starts with a step');
    const boxes = structuredClone(game.presentation.boxes);
    assert.equal(game.wire({ node: upper, port: { kind: 'out' } }, { node: lower, port: { kind: 'arg', index: 0 } }), undefined);
    const [a2, b2] = ends(game, upper, lower);
    if (straight) assert.ok(Math.abs(a2 - b2) < 1e-6, `a step of ${offset} stays`);
    else assert.deepEqual(game.presentation.boxes, boxes);
    // Nothing moves up or down, and only one block moves.
    assert.equal(game.presentation.boxes[upper].y, boxes[upper].y);
    assert.equal(game.presentation.boxes[lower].y, boxes[lower].y);
    assert.ok(game.presentation.boxes[upper].x === boxes[upper].x || game.presentation.boxes[lower].x === boxes[lower].x);
  }
});

test('a Number refuses to land on a pipe and can land elsewhere without reflow', () => {
  const shift = new Shift({ id: 'step_room', title: 'Steps', intro: '', levels: [{
    id: 'more', title: 'More', kind: 'def', statement: '(n : Nat) : Nat', start: 'Nat.add n 0',
    solution: 'Nat.add n 5', values: [{ n: '3' }], allows: { constants: ['Nat.add'], numerals: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const root = rootOf(game.machine)!;
  const input = game.machine.wires.find(w => w.from.node === root.id && w.from.port.kind === 'port')!;
  checkBoardClear(game, 'opening', true, input.id);
  const pipe = game.scene.full!.wires.find(w => w.wire.id === input.id)!;
  const plan = game.exactLanding({ kind: 'const', name: '0' }, { zone: root.id, layer: 0 });
  const at = { x: pipe.from.x, y: pipe.from.y + 85 };
  const before = game.presentation;
  assert.ok(plan.land({ kind: 'click', at }).refusal);
  assert.ok(plan.commit({ kind: 'click', at }).refusal);
  assert.equal(game.presentation, before);
  assert.ok(plan.commit({ kind: 'auto', at }).id);
  for (const [id, box] of Object.entries(before.boxes)) assert.deepEqual(game.presentation.boxes[id], box);
  checkBoardClear(game, 'after placement', true, input.id);
  game.arrange();
  checkBoardClear(game, 'after tidying', true, input.id);
});

// An inferred argument is not a new local variable. Unless the job declares
// its name, no socket should introduce a binder to stand for its known value.
function checkInferredLabels(scene: Scene, declared: ReadonlyMap<string, readonly string[]>, where: string) {
  for (const { id, node, sockets } of scene.ctx.parts.byId.values()) {
    if (node.kind !== 'const' && node.kind !== 'self' && node.kind !== 'build') continue;
    const names = declared.get(node.kind === 'const' ? shownName(node.name) : node.kind === 'self' ? scene.nodes[0].title : '') ?? [];
    for (const q of sockets) {
      if (q.socket?.kind !== 'arg' || q.filled === undefined || q.capped || q.error || names.includes(q.label)) continue;
      assert.ok(!q.showName, `${where}: resolved argument ${id}/${q.key} still stands for ${q.label}`);
    }
  }
}

// A board's input tags stand in the order the level declares its inputs, left
// to right, the order the example picker lists them in. The wiring and the
// sliding of a tag over a straight pipe never reorder them.
function checkInputOrder(game: ReturnType<typeof deferredGame>, where: string) {
  const { statement } = game.shift.level(game.i);
  const declared = game.shift.boardTerms(game.i, statement, '_').docks.map(d => d.name);
  const root = game.scene.nodes[0];
  const tags = root.plugs.filter(q => q.outlet?.kind === 'port' && q.pill && q.layer === 0 && declared.includes(q.label));
  const shown = tags.toSorted((a, b) => a.pill!.x - b.pill!.x).map(q => q.label);
  assert.deepEqual(shown, declared.filter(n => shown.includes(n)), `${where}: input tags are out of declared order`);
}

nightlyTest('campaign boards keep their tags in frame and their work clear', () => {
  const shifts = shiftFixtures(...readManifest().chapters, ...readManifest('sandbox/').chapters.map(file => `sandbox/${file}`));
  const game = deferredGame(shifts);
  for (const [c, shift] of shifts.entries()) {
    for (const [i, job] of shift.chapter.levels.entries()) {
      game.open(c, i, true);
      const name = `${shift.chapter.id}/${job.id}`;
      const names = shift.declaredNames(i);
      checkInferredLabels(game.scene, names, `${name} opening`);
      checkTagRoom(game.scene, `${name} opening`);
      checkInputOrder(game, name);
      checkTagText(game.scene, `${name} opening`);
      checkStraightPipes(game.scene, `${name} opening`);
      // Sample the start, middle and end of each chapter, and the reported board.
      if (name === 'products/swap') game.refineRoutes();
      if (i === 0 || i === Math.floor(shift.chapter.levels.length / 2) || i === shift.chapter.levels.length - 1 || name === 'products/swap') {
        checkLandingWash(game, name);
        checkDocksAcrossZoom(game, name);
      }
      // The deep audit drains the router twice on every board. Nightly keeps
      // the full route check for jobs with Number or Build controls.
      const route = process.env.PIPES_ALL_LAYOUTS === '1' || !!job.allows.numerals
        || game.scene.nodes.some(v => game.buildSteps(v.id));
      checkBoardClear(game, `${name} opening`, route);
      if (route) checkFlankedInputs(game, `${name} opening`);
      game.arrange();
      checkBoardClear(game, `${name} tidied`, route);
      game.load(game.referenceBoard(game.machine));
      checkInferredLabels(game.scene, names, `${name} solved`);
      checkTagRoom(game.scene, `${job.id} solved`);
      checkTagText(game.scene, `${name} solved`);
      checkStraightPipes(game.scene, `${name} solved`, false);
    }
    for (const scene of shift.chapter.scenes ?? []) {
      const checked = new Set<ReturnType<typeof stageBoard>>();
      for (const beats of [scene.beats, scene.short ?? []]) {
        for (const [b, beat] of beats.entries()) {
          const board = stageBoard(beats, b);
          if (!board || checked.has(board)) continue;
          checked.add(board);
          const i = shift.anchor(scene.before);
          const layout = boardGeometry(shift, i, board, { route: false }).scene;
          const where = `${shift.chapter.id}/${scene.id} ${beat.id}`;
          checkInferredLabels(layout, shift.declaredNames(i), where);
          checkTagRoom(layout, where);
          checkTagText(layout, where);
          checkStraightPipes(layout, where);
          checkBoardItems(layout.full ?? layout, where);
        }
      }
    }
  }
});

// A port sits at the same place on its tag at every zoom: zooming changes
// what a tag shows, never where it or its dot is drawn.
function checkDocksAcrossZoom(game: LayoutGame, name: string) {
  const marks = (scale: number) => {
    const svg = renderScene(game.scene, scale, { P: PALETTES.light, selected: null, core: game.result.core });
    // Plug dots, not the open zoom's diagram of a block's types.
    const plugs = svg.replace(/<g class="signature-inset".*?<\/g>/gs, '');
    return [...plugs.matchAll(/<circle cx="[^"]+" cy="[^"]+" r="4"|<path data-plug-hit="" d="[^"]+"/g)].map(([m]) => m).sort();
  };
  const home = marks(PRESET.closed);
  for (const scale of [PRESET.far, PRESET.open, MAX_SCALE]) assert.deepEqual(marks(scale), home, `${name} at ${scale}x`);
}

function checkLandingWash(game: ReturnType<typeof deferredGame>, name: string) {
  const view = { placing: { kind: 'lambda' }, feeding: null, camera: { x: 0, y: 0, scale: 1 } } as View;
  const wash = placementWash(game, view);
  for (const zone of game.scene.nodes.filter(v => v.shape === 'zone')) {
    for (const surface of zone.banded ? [zone, ...zone.islands, zone.floor!] : [zone]) {
      for (const x of [.09, .5, .91]) for (const y of [.12, .55, .87]) {
        const at = { x: surface.x + x * surface.w, y: surface.y + y * surface.h };
        const { target, plan, gesture } = placementOutcome(game, view, at);
        if (target?.feeds) continue; // This wash is for the unpiped tool.
        const aim = plan?.land(gesture);
        const washed = wash.some(box => inside(box, at));
        assert.equal(!!aim?.box && !aim.refusal, washed, `${name}/${zone.id} at ${at.x},${at.y}`);
        if (washed) assert.ok(inside(aim!.box!, at));
      }
    }
  }
}

// Leave room to work in a flat blueprint, and put it left of its Build so
// the function pipe can meet the Build's left input from outside the block.
test('an empty blueprint has room to work and feeds a Build from the left', () => {
  const shift = new Shift({ id: 'flat_zone', title: 'Flat zone', intro: '', layers: false, levels: [{
    id: 'increment', title: 'Increment', kind: 'def', statement: '(n : Nat) : Nat',
    start: 'let f := fun x => _; f n', solution: 'let f := fun x => Nat.succ x; f n',
    allows: { constants: ['Nat.succ'], blueprint: true, lambda: true, build: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const scene = game.scene.full!;
  const zone = scene.nodes.find(v => v.kind === 'lambda' && v.blueprint)!;
  const build = scene.nodes.find(v => v.kind === 'build')!;
  assert.ok(game.machine.wires.some(w => w.from.node === zone.id && w.to.node === build.id && w.to.port.kind === 'fn'));
  assert.ok(zone.x + zone.w < build.x);
  checkSidePorts(scene, game.result.core, zone, build);
  const { x, y, w, h } = zone.floor!;
  const plan = game.exactLanding({ kind: 'const', name: 'Nat.succ' }, { zone: zone.id, layer: zone.layer });
  assert.ok(plan.land({ kind: 'auto', at: { x: x + w / 2, y: y + h / 2 } }).box);
  assert.ok(plan.wash().length);
});

test('Hint trims an unwired trailing input on a supplied Build', () => {
  const shift = new Shift({ id: 'fixture', title: 'Fixture', intro: 'Fixture', levels: [{
    id: 'forward', title: 'Forward', kind: 'theorem', statement: '(p q : Prop) (hp : p) (hq : q) : q → p',
    allows: { constants: [], blueprint: true, build: true, lambda: true },
    start: { detached: 'let f := fun (x : p) (y : q) => x; f hp _' },
    solution: 'let f := fun (x : p) (y : q) => x; f hp',
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const starter = game.machine, { ref, unseen } = game.hintGuide(starter);
  const build = starter.nodes.find(n => n.kind === 'build')!, root = rootOf(starter)!;
  const hint = () => nextJobHint(game.machine, ref, game.analysis, { starter, unseen });
  assert.equal(game.wire({ node: root.id, port: { kind: 'port', port: root.ports[3].id } },
    { node: build.id, port: { kind: 'arg', index: 1 } }), undefined);
  assert.notEqual(hint().kind, 'trim-build');
  assert.ok(game.undo());
  const trim = hint();
  assert.ok(trim.kind === 'trim-build' && trim.node === build.id);
  game.applyHint(trim);
  assert.deepEqual(game.machine.wires, starter.wires);
  assert.equal(game.buildSteps(build.id)?.count, 1);
  assert.equal(hint().kind, 'wire');
});

function checkJob(shift: Shift, i: number, game?: ReturnType<typeof deferredGame>) {
  const job = shift.level(i), name = `${shift.chapter.id}/${job.id}`;
  const starter = game?.machine ?? startMachine(shift, i);
  const opening = game?.result ?? shift.check(i, starter);
  assert.deepEqual(opening.machines.at(-1)!.verdict.errors.filter(e => !e.gap), [], `${name}: fresh start has a type error`);
  assert.equal(game?.solved ?? shift.solved(i, opening), false, `${name}: fresh start wins`);

  const ref = game?.referenceBoard(starter, true) ?? shift.machine(i, { solution: true, locked: true });
  const supplied = starterParts(starter, ref);
  assert.ok(supplied, `${name}: start does not match the solution`);
  const result = shift.check(i, ref);
  assert.ok(shift.solved(i, result), `${name}: the reference board shown to the player does not win`);
  const { core, machines } = result;
  const { analysis } = machines.at(-1)!;
  if (job.kind === 'theorem') {
    const claim = analysis.sockets.get(rootOf(ref)!.id)?.find(s => s.socket.kind === 'result')?.expected;
    assert.ok(claim, `${name}: missing proof goal formula`);
    const formula = analysis.metas.show(claim);
    if (/[∧∨→¬∀∃↔]/u.test(formula)) assert.ok(proofReading(shift.chapter.id, job.id)?.trim(), `${name}: missing reading for ${formula}`);
  }
  if (!game) return;
  const start = game.presentation, layers = assignLayers(ref, analysis);
  for (const block of job.startingBlocks ?? []) {
    const kind = block.kind === 'built' ? 'build' : block.kind;
    const used = ref.nodes.filter(n => !n.locked && n.kind === kind && (block.name === undefined || ('name' in n && n.name === block.name)))
      .map(n => layerOf(layers, n.id));
    const layer = block.level ?? 0;
    if (used.length) assert.ok(used.includes(layer), `${name}: ${block.name ?? block.kind} starts on layer ${layer}, reference uses ${[...new Set(used)]}`);
  }

  // All missing parts must fit together with room to drop each a grid step
  // off center. Keep the actual opening's walls, dividers and blocks in place.
  const parts = readParts(ref, analysis, core, [], layers, game.flat, zoneLabels(shift.zones[i]), shift.declaredNames(i), shift.jobTitles(i));
  const solved = blankPresentation();
  const layout = context(parts, solved, ref.wires);
  arrange(layout, rootOf(ref)!.id, true);
  const p = blankPresentation(), ctx = { ...layout, p };
  for (const [k, n] of supplied) {
    if (!parts.byId.has(k)) continue;
    p.boxes[k] = start.boxes[n.id];
    if (!solved.floors[k]) continue;
    const floor = p.floors[k] = start.floors[n.id];
    const { w, h } = solved.floors[k];
    assert.ok(floor.w >= w && floor.h >= h, `${name}: ${n.id} opens at ${floor.w}×${floor.h}, solution uses ${w}×${h}`);
    if (start.islands[n.id]) p.islands[k] = start.islands[n.id];
  }
  // Place large parts first. Leave each in the way of the rest, rather
  // than counting the same free space once per block.
  const missing = parts.order.filter(k => !supplied.has(k) && supplied.has(parts.byId.get(k)!.holder!));
  const area = (k: string) => solved.boxes[k].w * solved.boxes[k].h;
  for (const k of missing.sort((a, b) => area(b) - area(a))) {
    const part = parts.byId.get(k)!, zone = part.holder!, layer = layerOfPart(ctx, k);
    const { w, h } = solved.boxes[k];
    const box = p.boxes[k] = { x: 0, y: 0, w: w + 2 * GRID, h: h + 2 * GRID };
    assert.ok(layerRect(ctx, zone, layer) && hasRoom(ctx, zone, layer, k),
      `${name}: no room for ${part.title || part.kind} in ${supplied.get(zone)!.id} on layer ${layer}`);
    Object.assign(box, findSpot(ctx, zone, layer, box, k));
  }
}

// Offer only what this level teaches or practises placing. A supplied block
// or a Match shape taught in a later level would give away the wrong move.
nightlyTest('each campaign palette offers exactly the curriculum placements for that level', () => {
  const shifts = shiftFixtures(...readManifest().chapters);
  const model = curriculum(shifts.map(shift => shift.chapter));
  for (const [j, shift] of shifts.entries()) {
    const steps = model[j].steps.filter(step => step.kind === 'level');
    for (const [i, job] of shift.chapter.levels.entries()) {
      const offered = paletteItems({ shift, i, job }).flatMap(s => s.items).map(({ key, template }) => {
        switch (template.kind) {
          case 'const': return key === 'number' ? 'number' : template.name;
          case 'match': return `match:${template.family}`;
          case 'map': case 'bind': return `${template.kind}:${template.impl.family}`;
          default: return template.kind;
        }
      });
      assert.deepEqual(offered.sort(), [...steps[i].placed].sort(), `${shift.chapter.id}/${job.id}`);
    }
  }
});

nightlyTest('fixed Match shapes preserve the campaign reference solutions', () => {
  for (const shift of shiftFixtures(...readManifest().chapters)) {
    for (const [i, job] of shift.chapter.levels.entries()) {
      if (!job.allows.match) continue;
      const machine = shift.machine(i, { solution: true });
      const matches = machine.nodes.filter(n => n.kind === 'match');
      if (!matches.length) continue;
      const { core, machines } = shift.check(i, machine);
      const { analysis } = machines.at(-1)!;
      for (const match of matches) {
        const pipe = machine.wires.find(w => w.to.node === match.id && w.to.port.kind === 'scrutinee')!;
        const input = analysis.outlets.get(pipe.from.node)!.find(o => samePort(o.outlet, pipe.from.port))!;
        const [family] = spine(core.whnf(analysis.metas.instantiate(input.type!)));
        assert.ok(family.tag === 'const', `${shift.chapter.id}/${job.id}: unknown reference Match family`);
        match.family = family.name;
      }
      const { verdict } = shift.check(i, machine).machines.at(-1)!;
      assert.equal(verdict.errors.length, 0, `${shift.chapter.id}/${job.id}: fixed Match shapes must preserve the solution`);
    }
  }
});

nightlyTest('every campaign job starts unsolved and has a winning reference board', () => {
  const shifts = shiftFixtures(...readManifest().chapters, ...readManifest('sandbox/').chapters.map(file => `sandbox/${file}`));
  const game = deferredGame(shifts);
  for (const [c, shift] of shifts.entries()) for (const [i, job] of shift.chapter.levels.entries()) {
    // Open the actual layout for supplied blocks (whose layers matter) and
    // block blueprints (where Game converts the solution). For other jobs
    // the board model suffices unless auditing all the campaign layouts.
    const layout = process.env.PIPES_ALL_LAYOUTS === '1' || job.startingBlocks?.length || (job.allows.blueprint && !job.allows.lambda);
    if (layout) game.open(c, i, true);
    checkJob(shift, i, layout ? game : undefined);
  }
});


// A callout card stands next to its subject, and its arrow reaches the subject
// straight or with one bend, ending on the subject's own edge. Neither the card
// nor the arrow crosses a block, a tag, a pipe or a drawn outline of the board,
// its zones and their layers. The arrow may enter the board across its outer
// edge.
nightlyTest('every campaign callout stands clear beside its subject with a short arrow', () => {
  type Pt = { x: number; y: number };
  type Line = { a: Pt; b: Pt };
  const edges = ({ x, y, w, h }: Rect): Line[] => [
    { a: { x, y }, b: { x: x + w, y } }, { a: { x, y: y + h }, b: { x: x + w, y: y + h } },
    { a: { x, y }, b: { x, y: y + h } }, { a: { x: x + w, y }, b: { x: x + w, y: y + h } }];
  const span = (l: Line) => ({ x: Math.min(l.a.x, l.b.x), y: Math.min(l.a.y, l.b.y), w: Math.abs(l.a.x - l.b.x), h: Math.abs(l.a.y - l.b.y) });
  // Strict overlap: touching edges do not count. A line is a box with no width or height.
  // The drawn arrow is rounded to a tenth.
  const E = .1, same = (u: number, v: number) => Math.abs(u - v) <= E;
  const between = (v: number, lo: number, size: number) => v > lo + E && v < lo + size - E;
  const meet = (lo1: number, n1: number, lo2: number, n2: number) => !n1 ? between(lo1, lo2, n2) || (!n2 && same(lo1, lo2))
    : !n2 ? between(lo2, lo1, n1) : Math.max(lo1, lo2) + E < Math.min(lo1 + n1, lo2 + n2);
  const overlaps = (p: Rect, q: Rect) => (p.w || q.w ? meet(p.x, p.w, q.x, q.w) : same(p.x, q.x)) && (p.h || q.h ? meet(p.y, p.h, q.y, q.h) : same(p.y, q.y));
  const onEdge = (box: Rect, p: Pt) => edges(box).some(l => { const r = span(l);
    return Math.abs(r.w ? p.y - r.y : p.x - r.x) < .2 && (r.w ? p.x >= r.x - .2 && p.x <= r.x + r.w + .2 : p.y >= r.y - .2 && p.y <= r.y + r.h + .2); });
  let checked = 0;
  for (const shift of shiftFixtures(...readManifest().chapters)) {
    const { chapter } = shift;
    for (const scene of chapter.scenes ?? []) for (const beats of [scene.beats, scene.short ?? []]) for (const [b, beat] of beats.entries()) {
      if (!beat.subject?.callout) continue;
      const at = `${chapter.id}/${scene.id}/${beat.id}`, i = shift.anchor(scene.before), board = stageBoard(beats, b)!;
      const { scene: drawn, root, floor, frame } = boardGeometry(shift, i, board);
      const { callout, calloutBox: card } = drawBoard(shift, i, board, PALETTES.light, beat);
      const path = callout.match(/<path d="M([^"]*)"/)![1].split('L').map(p => { const [x, y] = p.split(' ').map(Number); return { x, y }; });
      const tip = path.at(-1)!, legs = path.slice(1).map((p, k) => ({ a: path[k], b: p }));
      assert.ok(card && path.length <= 3, `${at}: one bend at most`);
      assert.ok(legs.every(({ a, b }) => a.x === b.x || a.y === b.y), `${at}: square legs`);
      assert.ok(legs.reduce((s, { a, b }) => s + Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 0) <= 160, `${at}: a short arrow`);
      const parts = drawn.nodes.filter(v => board.upper || v === root || v.y + v.h > floor.y);
      const pills = parts.flatMap(v => v.plugs.flatMap(q => q.pill ? [{ q, box: q.pill }] : []));
      const blocks = parts.filter(v => v.shape === 'block');
      const pipes = drawn.wires.filter(w => w.path.every(p => p.x >= frame.x && p.x <= frame.x + frame.w && p.y >= frame.y && p.y <= frame.y + frame.h))
        .flatMap(w => w.path.slice(1).map((p, k) => ({ a: w.path[k], b: p })));
      const outlines = parts.filter(v => v.shape !== 'block').flatMap(v => [...v === root ? [] : [v], ...v.floor ? [v.floor] : [], ...v.islands, ...v.steps ?? []])
        .flatMap(edges);
      // A tag's own outline is slanted at one end and leaves out its type socket.
      const outline = (part: Part, q: Part['plugs'][number]): Pt[] => q.side === 'top' || q.side === 'bottom'
        ? tagOutline(q.pill!, q.side, q.unit ?? 1, !!q.boxed, passesThrough(part) && !!q.tag)
        : edges(q.pill!).map(l => l.a);
      const onPolygon = (poly: Pt[], p: Pt) => poly.some((a, k) => {
        const b = poly[(k + 1) % poly.length], len = Math.hypot(b.x - a.x, b.y - a.y);
        return Math.abs(Math.hypot(p.x - a.x, p.y - a.y) + Math.hypot(p.x - b.x, p.y - b.y) - len) < .2;
      });
      const inPolygon = (poly: Pt[], p: Pt) => !onPolygon(poly, p) && poly.reduce((odd, a, k) => {
        const b = poly[(k + 1) % poly.length];
        return (a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y) ? !odd : odd;
      }, false);
      const hits = parts.flatMap(v => v.plugs.flatMap(q => q.pill ? [{ box: q.pill, poly: outline(v, q) }] : [])).filter(({ poly }) => onPolygon(poly, tip));
      const target = hits.map(({ box }) => box);
      for (const { poly } of hits) for (const { a, b } of legs) for (let t = 0; t < 1; t += .05)
        assert.ok(!inPolygon(poly, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), `${at}: arrow stops at its tag's edge`);
      // Only what lies inside the frame is drawn.
      const cut = (r: Rect): Rect[] => {
        const x = Math.max(r.x, frame.x), y = Math.max(r.y, frame.y);
        const w = Math.min(r.x + r.w, frame.x + frame.w) - x, h = Math.min(r.y + r.h, frame.y + frame.h) - y;
        return w >= 0 && h >= 0 && w + h > 0 ? [{ x, y, w, h }] : [];
      };
      const lines = [...outlines, ...pipes].map(span).flatMap(cut), boxes = [...blocks, ...pills.map(p => p.box)];
      for (const thing of [...lines, ...boxes]) assert.ok(!overlaps(card, thing), `${at}: card clear of the board`);
      for (const leg of legs.map(span)) for (const thing of [...lines, ...boxes.filter(box => !target.includes(box))]) assert.ok(!overlaps(leg, thing), `${at}: arrow clear of the board`);
      // The tip lands on its tag's own edge, on a block, or on the pipe.
      assert.ok(target.length || blocks.some(v => onEdge(v, tip)) || pipes.some(l => onEdge(span(l), tip)), `${at}: tip on its subject`);
      checked++;
    }
  }
  assert.ok(checked > 0);
});
