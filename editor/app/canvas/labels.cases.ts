import assert from 'node:assert/strict';
import test from 'node:test';
import { Shift } from '../../level.ts';
import { shiftFixtures } from '../game-fixture.ts';
import { makeBoard } from '../board.ts';
import { assignLayers } from '../layers.ts';
import { readParts } from './parts.ts';
import { K, tagLabel, tagOutline, tagTextW } from './geometry.ts';
import { Game } from '../state.ts';
import { renderScene } from './render.ts';
import { floorCamera } from './framing.ts';
import { PALETTES } from './theme.ts';

const [shift] = shiftFixtures('fixtures/boards.json');

test('pass-through tags point right on either boundary; one-way tags stay slanted', () => {
  const pill = { x: 0, y: 0, w: 100, h: 20 };
  for (const side of ['top', 'bottom'] as const) {
    const outline = tagOutline(pill, side, 1, false, true);
    assert.deepEqual(outline.map(p => p.x), [4, 90, 100, 90, 4]);
    assert.deepEqual(outline.map(p => p.y), [0, 0, 10, 20, 20]);
    assert.equal(tagOutline(pill, side, 1, false).length, 4);
  }
});

// The plugs of the board's block for `name`: its inputs, then its output.
function block(statement: string, term: string | { detached: string }, name: string, flat = false) {
  const { machine, result } = shift.sceneBoard(0, { upper: true, statement, term });
  const { analysis, problems } = result.machines.at(-1)!;
  const layers = assignLayers(machine, analysis, makeBoard(machine).presentation.layers);
  const part = [...readParts(machine, analysis, result.core, problems, layers, flat).byId.values()]
    .find((p) => p.node.kind === 'const' && p.node.name === name)!;
  return { inputs: part.sockets, out: part.outlets[0] };
}
// The names of the block's inputs that show on their sockets.
const named = (b: ReturnType<typeof block>) => b.inputs.flatMap((q) => q.showName ? [q.label] : []);
const words = (type: string | undefined): string[] => type!.match(/[^\s()→×=]+/g) ?? [];

test('two nested case goals stay whole and distinct at fit scale', () => {
  const [chapter] = shiftFixtures('computation_and_cases.json');
  const game = new Game([chapter]);
  game.open(0, chapter.anchor('either_order'), true);
  const measures = game.scene.nodes.flatMap(v => v.kind === 'arm' && game.scene.byId.get(v.holder!)?.holder !== game.scene.nodes[0].id
    ? v.plugs.filter(q => q.tag?.result).map(q => ({ q, id: v.id })) : []);
  assert.equal(measures.length, 2);
  const { scale } = floorCamera(game.scene, 850, 600);
  const svg = renderScene(game.scene, scale, { P: PALETTES.light, selected: null });
  const visible = measures.map(({ id, q }) => {
    assert.ok(tagLabel(q.pill!, !!q.boxed).w + 1e-6 >= tagTextW(q.text!) + K.TAG_PAD);
    const group = svg.split(`data-socket="${id}|result"`)[1]?.split('</g>')[0];
    const printed = group?.match(/<text\b[^>]*>([^<]*)<\/text>/)?.[1];
    assert.ok(printed && !printed.includes('…'));
    return printed;
  });
  assert.notEqual(visible[0], visible[1]);
});

test('captured Shape leaves space at the Match input tag', () => {
  const [chapter] = shiftFixtures('sums.json');
  const game = new Game([chapter]);
  game.open(0, chapter.anchor('nothing'), true);
  const match = game.scene.nodes.find(n => n.kind === 'match')!;
  const pill = match.plugs.find(q => q.socket?.kind === 'scrutinee')!.pill!;
  const wire = game.scene.wires.find(w => w.wire.from.node === game.scene.nodes[0].id && w.wire.to.node !== match.id)!;
  const gap = 6;
  for (const [i, b] of wire.path.slice(1).entries()) {
    const a = wire.path[i];
    assert.ok(Math.max(a.x, b.x) < pill.x - gap || Math.min(a.x, b.x) > pill.x + pill.w + gap
      || Math.max(a.y, b.y) < pill.y - gap || Math.min(a.y, b.y) > pill.y + pill.h + gap);
  }
});

test('a block writes its labels with the values the board names, and shows none of its own names', () => {
  const b = block('(α β : Type) (a : α) (b : β) : β × α', 'Prod.mk b a', 'Prod.mk');
  assert.deepEqual(named(b), []);
  assert.deepEqual(words(b.out.type), ['β', 'α']);
});

test('an input given a value without a name keeps the block\'s name, shown on its socket', () => {
  const b = block('(α : Type) (f : α → α) (b : α) : f b = f b', 'Eq.refl (f b)', 'Eq.refl');
  assert.deepEqual(named(b), ['a']);
  assert.deepEqual(words(b.out.type), ['a', 'a']);
});

test('a block nothing says anything about writes its own names, not unknowns', () => {
  const b = block('(α : Type) : α → α', { detached: 'Prod.mk _ _' }, 'Prod.mk');
  assert.deepEqual(named(b), ['α′', 'β']);
  assert.deepEqual(words(b.out.type), ['α′', 'β']);
  assert.ok(b.inputs.every((q) => !q.type!.includes('?')));
});

test('a flat board writes out an input whose socket it leaves out, even a value without a name', () => {
  const b = block('(a b : Nat) (h : a = b) : Nat.succ a = Nat.succ b', 'congrArg (fun x => Nat.succ (Nat.succ x)) h', 'congrArg', true);
  assert.deepEqual(named(b), []);
  assert.ok(!words(b.out.type).includes('f'));
});

test('a level board writes long port types whole and titles an earlier theorem’s block', () => {
  const allows = { constants: ['pair_up', 'Prod.mk'] };
  const shift = new Shift({ id: 'whole', title: 'Whole', intro: '', levels: [
    { id: 'pair_up', title: 'Pair up', kind: 'theorem', statement: '(n : Nat) : n = n', solution: 'Eq.refl n', allows: { constants: ['Eq.refl'] } },
    { id: 'use', title: 'Use', kind: 'def', statement: '(f : Nat → List (Nat × Nat) → Option (List Nat)) (n : Nat) : Nat', solution: 'n', allows,
      start: { detached: 'let p := pair_up n; let q := Prod.mk f p; n' } },
  ] });
  const game = new Game([shift]);
  game.open(0, 1, true);
  const theorem = game.scene.nodes.find(v => v.node.kind === 'const' && v.node.name !== 'Prod.mk' && v.shape === 'block')!;
  assert.ok(theorem.title);
  assert.ok(!renderScene(game.scene, 1, { P: PALETTES.light, selected: null }).replace(/ data-tip="[^"]*"/g, '').includes('…'));
});

test('a Match arm writes a long split type whole', () => {
  const shift = new Shift({ id: 'split', title: 'Split', intro: '', levels: [
    { id: 'use', title: 'Use', kind: 'def', statement: '(v : List (Nat × Nat × Nat × Nat × Nat × Nat)) : Nat', solution: '0', allows: { constants: [] },
      start: { detached: 'let m := match v with\n  | List.nil => _\n  | List.cons x xs => _; _' } },
  ] });
  const game = new Game([shift]);
  game.open(0, 0, true);
  const svg = renderScene(game.scene, 3, { P: PALETTES.light, selected: null }).replace(/ data-tip="[^"]*"/g, '');
  assert.match(svg, /class="arm-label">(?:(?!<\/g>).)*List/);
  assert.ok(!svg.includes('…'));
});
