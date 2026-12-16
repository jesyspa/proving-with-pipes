import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { rootOf, samePort } from '../graph.ts';
import { spine } from '../../core/terms.ts';
import { inside } from './canvas/geometry.ts';
import { controlSelector } from './interact/first-use.ts';
import { tour, unseenSteps, WalkthroughRun } from './interact/walkthrough.ts';
import { SaveStore } from './persistence.ts';
import { placementOutcome, placementWash } from './interact/placement.ts';
import type { Placement } from './state.ts';
import type { View } from './view.ts';
import { paletteItems } from './interact/palette.ts';
import { deferredGame, layered, shiftFixtures } from './game-fixture.ts';
import { Game } from './state.ts';
import { readChapter } from '../../campaign/read.mjs';
import { Shift } from '../level.ts';
import { CampaignFiles } from './campaign-files.ts';
import { parseManifest } from '../../campaign/schema.mjs';

const files = ['fixtures/boards.json'];
const shifts = layered(shiftFixtures(...files));
const game = deferredGame(shifts);
function open(id: string) {
  game.open(0, shifts[0].index.get(id)!, true);
  return game;
}
const root = (game: Game) => game.machine.nodes.find((n) => n.kind === 'machine')!.id;

test('sandbox has no curriculum highlights', () => {
  const files = new CampaignFiles('sandbox', '/campaign/sandbox/');
  files.manifest = parseManifest(JSON.parse(readFileSync('campaign/sandbox/campaign.json', 'utf8')));
  const shift = new Shift(readChapter('sandbox/sandbox.json'), true);
  const game = new Game({ outline: files.outline, shift: () => shift });
  game.open(0, 0, true);
  assert.deepEqual(game.highlights, []);
});

test('a palette badge marks blocks, not actions', () => {
  assert.equal(controlSelector('built'), '#palette [data-palette="build"]');
  assert.equal(controlSelector('input'), undefined);
  assert.equal(controlSelector('blueprint'), undefined);
});

test('walkthrough dismissal and skip persist for this player and only for this run', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) };
  const player = () => new SaveStore(storage, 'main');
  let save = player();
  const pending = () => unseenSteps([...tour, 'blocks', 'hotkeys'], id => save.sawStep(id), id => tour.includes(id as typeof tour[number]));
  const run = new WalkthroughRun(pending(), ids => save.markSteps(ids));
  assert.equal(run.step, 'pipes');
  run.next(false);
  assert.equal(run.step, 'problems');
  assert.deepEqual(pending(), tour.slice(1));
  run.next(true);
  assert.equal(run.step, undefined);
  save = player();
  assert.deepEqual(pending(), []);
  assert.deepEqual(unseenSteps(['blocks', 'hotkeys'], id => save.sawStep(id), () => true), ['blocks', 'hotkeys']);
  data.clear();
  save = player();
  assert.deepEqual(pending(), tour);
});

test('a job block takes its statement\'s inputs and hands on a function its job returns', () => {
  const chapter = readChapter('fixtures/boards.json');
  const shift = new Shift({ ...chapter, levels: [...chapter.levels, {
    id: 'paint_in_steps', title: 'Paint in two steps', kind: 'def', statement: '(c : Color) (s : Shape) : Image',
    allows: { constants: ['paint_with'], match: false, self: false, blueprint: false, build: true, lambda: false },
    solution: 'paint_with c s',
  }] });
  const game = deferredGame([shift]);
  game.open(0, shift.index.get('paint_in_steps')!, true);
  const { template } = paletteItems(game).flatMap((s) => s.items).find((item) => item.key === 'const:paint_with')!;
  game.place(template, root(game));
  assert.ok(template.kind === 'const');
  const block = game.machine.nodes.find((n) => n.kind === 'const' && n.name === template.name);
  assert.ok(block?.kind === 'const');
  assert.equal(block.applyCount, 1);
});

test('Build lets arguments go in before the function and only removes an unused last input', () => {
  const chapter = readChapter('fixtures/boards.json');
  const shift = new Shift({ ...chapter, levels: [...chapter.levels, {
    id: 'apply_painter', title: 'Apply a painter', kind: 'def', statement: '(f : Color → Shape → Image) (c : Color) (s : Shape) : Image',
    allows: { constants: [], match: false, self: false, blueprint: false, build: true, lambda: false },
    solution: 'f c s',
  }] });
  const game = deferredGame([shift]);
  game.open(0, shift.index.get('apply_painter')!, true);
  const board = rootOf(game.machine)!;
  game.place({ kind: 'build' }, board.id);
  const build = game.scene.nodes.find(n => n.kind === 'build')!.id;
  const plug = (index: number) => game.scene.byId.get(build)!.plugs.find(q => q.socket?.kind === 'arg' && q.socket.index === index);
  const end = (i: number) => ({ node: board.id, port: { kind: 'port', port: board.ports[i].id } } as const);
  const arg = (index: number) => ({ node: build, port: { kind: 'arg', index } } as const);
  const steps = () => game.buildSteps(build);
  assert.ok(plug(0)?.wireable && plug(0)?.pill);
  assert.equal(plug(1), undefined);
  assert.ok(game.wireFits(end(1), arg(0)));
  assert.equal(game.wire(end(1), arg(0)), undefined);
  assert.ok(plug(0)?.wired);
  assert.equal(game.wire(end(0), { node: build, port: { kind: 'fn' } }), undefined);
  assert.ok(plug(1)?.pill);
  assert.equal(steps()?.less, true);
  assert.equal(game.wire(end(2), arg(1)), undefined);
  assert.equal(steps()?.less, false);
  assert.ok(game.stepBuild(build, -1));
  const wireTo = (kind: string, index?: number) => game.machine.wires.find(w => w.to.node === build && w.to.port.kind === kind && (index === undefined || samePort(w.to.port, arg(index).port)))!.id;
  game.remove({ kind: 'wire', id: wireTo('arg', 1) });
  assert.equal(game.stepBuild(build, -1), undefined);
  assert.equal(game.stepBuild(build, 1), undefined);
  game.remove({ kind: 'wire', id: wireTo('fn') });
  assert.ok(plug(1)?.wireable && plug(1)?.pill);
  assert.equal(plug(2), undefined);
});

test('a pair Match shows its input shape before wiring and opens only for a pair', () => {
  const shift = new Shift({ id: 'pair_match', title: 'Pair Match', intro: '', matchFamilies: ['Prod', 'Bool'], levels: [{
    id: 'first_part', title: 'First part', kind: 'def', statement: '(p : Nat × Bool) (n : Nat) : Nat',
    solution: 'match p with | Prod.mk a b => a', allows: { constants: ['Nat.succ'], match: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const items = paletteItems(game).flatMap(s => s.items);
  assert.equal(items.length, 1);
  const [item] = items;
  assert.equal(game.place(item.template, root(game)), undefined);
  const match = game.scene.nodes.find(n => n.kind === 'match')!;
  const input = { node: match.id, port: { kind: 'scrutinee' } } as const;
  const plug = () => game.scene.byId.get(match.id)!.plugs.find(q => q.socket?.kind === 'scrutinee')!;
  const board = rootOf(game.machine)!;
  const source = (i: number) => ({ node: board.id, port: { kind: 'port', port: board.ports[i].id } } as const);
  const socket = game.analysis.sockets.get(match.id)!.find(s => s.socket.kind === 'scrutinee')!;
  const [head, args] = spine(socket.expected!);
  assert.deepEqual(head, { tag: 'const', name: 'Prod' });
  assert.equal(args.length, 2);
  assert.ok(args.every(a => game.analysis.metas.isUnsolved(a)));
  assert.ok(plug().type && plug().missing);
  assert.ok(!game.machine.nodes.some(n => n.kind === 'arm'));
  assert.equal(game.wireFits(source(1), input), false);
  assert.equal(game.wireFits(source(0), input), true);
  assert.equal(game.wire(source(0), input), undefined);
  assert.ok(game.machine.nodes.some(n => n.kind === 'arm' && n.ctor === 'Prod.mk'));
});

test('a supplied Match does not take a palette slot', () => {
  const shift = new Shift({ id: 'supplied_match', title: 'Supplied Match', intro: '', levels: [{
    id: 'next', title: 'Next', kind: 'def', statement: '(p : Nat × Bool) : Nat',
    start: 'match p with | Prod.mk a b => _', solution: 'match p with | Prod.mk a b => Nat.succ a',
    allows: { constants: ['Nat.succ'], match: true },
  }] });
  const items = paletteItems({ shift, i: 0, job: shift.level(0) }).flatMap(s => s.items);
  assert.deepEqual(items.map(item => item.template), [{ kind: 'const', name: 'Nat.succ' }]);
});

function placing(tool: Placement) {
  return { placing: tool, feeding: null, camera: { x: 0, y: 0, scale: 1 } } as unknown as View;
}

test('a Match gap masks the parent floor; only a clear spot in a case takes the block', () => {
  const shift = new Shift({ id: 'match_drop', title: 'Match drop', intro: '', layers: false, levels: [{
    id: 'predecessor', title: 'Predecessor', kind: 'def', statement: '(n : Nat) : Nat',
    start: 'match n with\n| Nat.zero => _\n| Nat.succ k => _',
    solution: 'match n with\n| Nat.zero => 0\n| Nat.succ k => k', allows: { constants: ['Nat.succ'], match: true },
  }] });
  const game = deferredGame([shift]);
  game.open(0, 0, true);
  const match = game.scene.nodes.find(v => v.kind === 'match')!;
  const [left, right] = game.scene.nodes.filter(v => v.holder === match.id);
  const floor = right.floor!;
  const view = placing({ kind: 'const', name: 'Nat.succ' });
  const wash = placementWash(game, view);
  const center = { x: floor.x + floor.w / 2, y: floor.y + floor.h / 2 };
  const gap = { x: (left.x + left.w + right.x) / 2, y: center.y };
  const refused = placementOutcome(game, view, gap);
  assert.ok(refused.plan!.land(refused.gesture).refusal);
  assert.ok(!wash.some(box => inside(box, gap)));
  const landing = placementOutcome(game, view, center);
  assert.equal(landing.target?.zone, right.id);
  assert.equal(landing.plan!.land(landing.gesture).refusal, undefined);
  assert.ok(wash.some(box => inside(box, center)));
});
