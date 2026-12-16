import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readChapter } from '../../../campaign/read.mjs';
import { Shift } from '../../level.ts';
import type { Pt } from '../board.ts';
import { Game } from '../state.ts';
import { hops } from './render.ts';
import { remember, routeAround, wireWidth } from './routing.ts';
import { Routes } from './routes.ts';
import type { RouteRequest } from './routes.ts';
import type { Plug } from './scene.ts';

const plug = (x: number, y: number, side: 'top' | 'bottom') => ({ at: { x, y }, side }) as Plug;
const room = { x: 0, y: 0, w: 1000, h: 1000 };
const obstacle = { box: { x: 150, y: 200, w: 120, h: 80 } };
const request = (id = 'w', obstacles = [obstacle]): RouteRequest => ({
  id, connection: id, a: plug(100, 100, 'bottom'), b: plug(300, 400, 'top'), width: wireWidth('type'),
  obstacles, room, fallback: () => { throw new Error('test route should fit'); },
});

test('removing a nearby obstacle does not replace a clear path with a cheaper one', () => {
  const routes = new Routes();
  routes.update([request('w', [{ box: { x: 90, y: 200, w: 60, h: 80 } }])]);
  const first = routes.path('w');
  const clear = request('w', []);
  assert.notDeepEqual(routeAround(clear.a, clear.b, clear.width, [], [], room), first);
  routes.update([clear]);
  assert.equal(routes.path('w'), first);
});

test('a room expansion keeps the path, but an obstacle across its lead blocks it', () => {
  const routes = new Routes();
  routes.update([request()]);
  const first = routes.path('w');
  routes.update([{ ...request(), room: { ...room, w: 1300 } }]);
  assert.equal(routes.path('w'), first);
  routes.update([request('w', [obstacle, { box: { x: 90, y: 150, w: 260, h: 30 } }])]);
  assert.notDeepEqual(routes.path('w'), first);
});

test('a new wire waits for its final route and routes around already settled tracks', () => {
  const routes = new Routes();
  const old = request();
  routes.update([old]);
  const first = routes.path('w')!;
  const added = { ...request('new'), a: plug(101, 100, 'bottom'), b: plug(301, 400, 'top') };
  routes.update([added, old], 0);
  assert.equal(routes.path('w'), first);
  assert.equal(routes.path('new'), undefined);
  assert.equal(routes.pending, true);
  routes.refine(Infinity);
  assert.equal(routes.pending, false);
  assert.equal(routes.path('w'), first);
  assert.deepEqual(routes.path('new'), routeAround(added.a, added.b, added.width, added.obstacles, remember(first, old.width, old.a), room));
});

const openRoomWire = (id: string, a: Plug, b: Plug) => ({
  ...request(id, []), a, b, room: { x: 0, y: 0, w: 150, h: 150 },
});

test('placing a block against the stroke reroutes a pipe even when its centerline is clear', () => {
  const routes = new Routes();
  const first = { ...openRoomWire('pipe', plug(70, 10, 'bottom'), plug(70, 140, 'top')), width: wireWidth('data') };
  routes.update([first]);
  const straight = routes.path(first.id);
  assert.ok(straight?.every(p => p.x === 70));
  routes.update([{ ...first, obstacles: [{ box: { x: 71, y: 50, w: 40, h: 40 } }] }]);
  assert.ok(routes.path(first.id)?.some(p => p.x < 70));
});

function checkBatchDetour(first: RouteRequest, second: RouteRequest, unchanged: string) {
  const crossing = (p: Pt[], q: Pt[]) => {
    const other = remember(q, second.width, second.a);
    return remember(p, first.width, first.a).some(a => other.some(b =>
      a.axis !== b.axis && a.lo < b.lane && b.lane < a.hi && b.lo < a.lane && a.lane < b.hi));
  };
  const edit = new Routes();
  edit.update([first]);
  const settled = edit.path(first.id)!;
  edit.update([first, second]);
  assert.equal(edit.path(first.id), settled);
  assert.ok(crossing(settled, edit.path(second.id)!));

  const batch = new Routes();
  batch.update([first, second]);
  assert.deepEqual(batch.path(unchanged), edit.path(unchanged));
  assert.ok(!crossing(batch.path(first.id)!, batch.path(second.id)!));
}

test('a batch can detour an earlier wire that could not see a later wire', () => {
  checkBatchDetour(
    openRoomWire('first', plug(70, 10, 'bottom'), plug(100, 100, 'top')),
    openRoomWire('second', plug(130, 30, 'bottom'), plug(50, 80, 'top')),
    'second',
  );
});

test('a batch can detour a later wire that took a shortcut across an earlier wire', () => {
  checkBatchDetour(
    openRoomWire('first', plug(70, 10, 'bottom'), plug(70, 140, 'top')),
    openRoomWire('second', plug(130, 30, 'bottom'), plug(10, 80, 'top')),
    'first',
  );
});

test("a function's wire and a value wire into one block do not cross beside its ports", () => {
  const spot = (x: number, y: number, side: 'top' | 'bottom' | 'left', spread = 0) => ({ at: { x, y }, side, spread }) as Plug;
  const box = { box: { x: 713, y: 580, w: 164, h: 56 } };
  const common = { obstacles: [box, { box: { x: 765, y: 553, w: 80, h: 27 } }], room: { x: 400, y: 0, w: 600, h: 800 }, fallback: () => { throw new Error('test route should fit'); } };
  const value: RouteRequest = { id: 'v', connection: 'v', a: spot(467, 60, 'bottom'), b: spot(795, 540, 'top'), width: wireWidth('data'), ...common };
  const fn: RouteRequest = { id: 'f', connection: 'f', a: spot(827, 430, 'bottom', 3), b: spot(698, 607, 'left', 3), width: wireWidth('data') + 3, ...common };
  const routes = new Routes();
  routes.update([value, fn]);
  routes.refine(Infinity);
  const crosses = remember(routes.path('v')!, value.width, value.a).some(a => remember(routes.path('f')!, fn.width, fn.a).some(b =>
    a.axis !== b.axis && a.lo < b.lane && b.lane < a.hi && b.lo < a.lane && a.lane < b.hi));
  assert.ok(!crosses);
});

test('straightening input bundles leaves room for a third pipe and preserves shared trunks', () => {
  const chapter = readChapter('fixtures/pictures.json');
  const game = new Game([new Shift({ ...chapter, layers: false, scenes: [], levels: [{
    ...chapter.levels[0], start: undefined, values: undefined,
    statement: '(c : Color) (s t : Shape) : Image', solution: 'Image.stack (Image.paint c s) (Image.paint c t)',
    allows: { constants: ['Image.paint', 'Image.stack', 'Shape.turn'], lambda: true },
    startingBlocks: [
      { id: 'zone', kind: 'lambda', ports: ['x'], x: 0, y: 0, inputs: { result: 'inside' } },
      { id: 'first', kind: 'const', name: 'Image.paint', in: 'zone', x: 0, y: 0, inputs: { 'arg:0': '@c', 'arg:1': 'zone.0' } },
      { id: 'turn', kind: 'const', name: 'Shape.turn', in: 'zone', x: 0, y: 0, inputs: { 'arg:0': 'zone.0' } },
      { id: 'second', kind: 'const', name: 'Image.paint', in: 'zone', x: 0, y: 0, inputs: { 'arg:0': '@c', 'arg:1': 'turn' } },
      { id: 'inside', kind: 'const', name: 'Image.stack', in: 'zone', x: 0, y: 0, inputs: { 'arg:0': 'first', 'arg:1': 'second' } },
      { id: 'outside', kind: 'const', name: 'Image.paint', x: 0, y: 0, inputs: { 'arg:0': '@c', 'arg:1': '@t' } },
      { id: 'result', kind: 'const', name: 'Image.stack', x: 0, y: 0, inputs: { 'arg:1': 'outside' }, delivers: true },
    ],
  }] })]);
  game.open(0, 0, true);
  const { wires } = game.scene.full ?? game.scene;
  const over = hops(wires);
  const width = wireWidth('data');
  const outlets = new Map(wires.map(w => [w.from, { at: w.from, side: 'bottom' as const }]));
  const runs = wires.flatMap(w => remember(w.path, width, outlets.get(w.from)!).map((run, i) => ({ ...run, hops: over.get(w.wire.id)![i] })));
  let shared = false, crossing = false;
  for (const [i, a] of runs.entries()) for (const b of runs.slice(i + 1)) {
    if (a.axis === b.axis && Math.min(a.hi, b.hi) > Math.max(a.lo, b.lo)) {
      if (a.source === b.source) shared ||= a.lane === b.lane;
      else assert.ok(Math.abs(a.lane - b.lane) > width, 'different pipes leave a visible gap');
    }
    if (a.axis === b.axis || a.source === b.source || b.lane < a.lo || b.lane > a.hi || a.lane < b.lo || a.lane > b.hi) continue;
    const [h, v] = a.axis === 0 ? [a, b] : [b, a];
    assert.ok(h.hops.includes(v.lane), 'a crossing is hopped, not joined at a bend');
    crossing = true;
  }
  assert.ok(shared, 'branches of one value can share a trunk');
  assert.ok(crossing, 'the board has a crossing to hop');
});
