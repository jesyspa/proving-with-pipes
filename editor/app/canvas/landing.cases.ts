import assert from 'node:assert/strict';
import test from 'node:test';
import { Shift } from '../../level.ts';
import { Game } from '../state.ts';
import type { Rect } from '../board.ts';
import { inside } from './geometry.ts';
import { landingGeometry, mergeWash } from './landing.ts';

const shape = { size: { w: 4, h: 2 }, sizable: true, footprint: ({ w, h }: { w: number; h: number }) => [{ x: 0, y: 0, w, h }] };
const room = { x: 0, y: 0, w: 12, h: 6 };
const wall = { x: 5, y: 0, w: 1, h: 5 };

test('placement keeps the exact center or grab offset and checks the whole footprint', () => {
  const { land, wash } = landingGeometry(room, [wall], { ...shape, sizable: false });
  assert.deepEqual(land({ kind: 'click', at: { x: 2.25, y: 1.5 } }).box, { x: .25, y: .5, ...shape.size });
  assert.equal(land({ kind: 'click', at: { x: 4, y: 3 } }).refused, 'overlap');
  const nearWall = { x: 1, y: 3 };
  assert.equal(land({ kind: 'click', at: nearWall }).refused, 'edge');
  // The wash marks where the body can reach, not every legal center.
  assert.ok(wash().some(box => inside(box, nearWall)));
  assert.deepEqual(land({ kind: 'move', at: { x: 8, y: 4 }, grab: { x: 1, y: .5 } }).box, { x: 7, y: 3.5, ...shape.size });
  const tagged = landingGeometry(room, [wall], { ...shape, footprint: size => [...shape.footprint(size), { x: size.w, y: 0, w: 2, h: 1 }] });
  assert.equal(tagged.land({ kind: 'move', at: { x: 0, y: 1 }, grab: { x: 0, y: 0 } }).refused, 'overlap');
});

test('zone click is nearest center while covering the click; draw validates exact size', () => {
  const plan = landingGeometry(room, [wall], shape), wash = plan.wash();
  assert.equal(wash, plan.wash());
  assert.deepEqual(plan.land({ kind: 'click', at: { x: 4.5, y: 1 } }).box, { x: 1, y: 0, ...shape.size });
  assert.equal(plan.land({ kind: 'draw', box: { x: 6, y: 0, w: 3, h: 2 } }).refused, 'too-small');
  // A click where no zone of the least size covers it says there is no room, whatever stops the centered one.
  const strip = landingGeometry({ x: 0, y: 0, w: 5, h: 6 }, [{ x: 0, y: 2, w: 5, h: 2 }], shape);
  assert.equal(strip.land({ kind: 'click', at: { x: 2.5, y: 3 } }).refused, 'no-room');
  assert.equal(plan.land({ kind: 'draw', box: { x: 4, y: 0, w: 4, h: 3 } }).refused, 'overlap');
  const box = { x: 6.25, y: .5, w: 5, h: 3 };
  assert.deepEqual(plan.land({ kind: 'draw', box }), { box, refused: undefined });
  for (let x = 0; x <= room.w; x += .25) for (let y = 0; y <= room.h; y += .25) {
    const at = { x, y };
    assert.equal(!plan.land({ kind: 'click', at }).refused, wash.some(b => inside(b, at)), `${x},${y}`);
  }
});

test('wash preserves exact fits and narrow gaps, not just bounding rectangles', () => {
  const plan = landingGeometry(room, [{ ...wall, x: 4, y: 0, h: room.h }], shape);
  assert.deepEqual(plan.wash(), [{ x: 0, y: 0, w: 4, h: 6 }, { x: 5, y: 0, w: 7, h: 6 }]);
  assert.deepEqual(mergeWash([{ x: 0, y: 0, w: 3, h: 1 }, { x: 0, y: 0, w: 1, h: 3 }]),
    [{ x: 0, y: 0, w: 1, h: 3 }, { x: 1, y: 0, w: 2, h: 1 }]);
});

function board() {
  const shift = new Shift({ id: 'landing', title: 'Landing', intro: '', levels: [{ id: 'id', title: 'Id', kind: 'def',
    statement: '(n : Nat) : Nat', solution: 'n', allows: { constants: ['Nat.succ'] } }] });
  const game = new Game([shift]);
  game.open(0, 0, true); game.setRange({ lower: 0, upper: 1 });
  return game;
}
const succ = { kind: 'const', name: 'Nat.succ' } as const;
const frame = ({ x, y, w, h }: Rect) => ({ x, y, w, h });

test('Game commits the preview without reflowing layer 0 or layer 1', () => {
  for (const [layer, y] of [[0, 250.75], [1, 25.75]]) {
    const game = board(), [zone] = game.scene.nodes;
    const before = structuredClone(game.presentation);
    const target = { zone: zone.id, layer };
    const tool = { kind: 'const', name: 'Nat' } as const;
    const plan = game.exactLanding(tool, target);
    assert.equal(game.exactLanding(tool, target), plan);
    const gesture = { kind: 'click', at: { x: 500.25, y } } as const;
    const aim = plan.land(gesture);
    assert.ok(aim.box && !aim.refusal);
    const put = plan.commit(gesture);
    assert.ok(put.id && !put.refusal);
    assert.deepEqual(frame(game.scene.byId.get(put.id)!), aim.box);
    assert.equal(game.scene.byId.get(put.id)!.layer, layer);
    for (const [id, box] of Object.entries(before.boxes)) assert.deepEqual(game.presentation.boxes[id], box);
    assert.deepEqual(game.presentation.floors, before.floors);
    const move = game.exactLanding({ kind: 'move', id: put.id }, target);
    const to = { kind: 'move', at: { x: 600.5, y: y + 1 }, grab: { x: 7, y: 13 } } as const;
    const moved = move.land(to);
    assert.ok(!moved.refusal);
    assert.equal(move.commit(to).id, put.id);
    assert.deepEqual(frame(game.scene.byId.get(put.id)!), moved.box);
    const placed = game.scene.byId.get(put.id)!;
    const layout = game.presentation;
    game.resize(put.id, { w: placed.w + placed.x + 1, h: placed.h }, { left: true });
    assert.equal(game.presentation, layout);
    game.resize(put.id, { w: placed.w + 10, h: placed.h });
    assert.deepEqual(frame(game.scene.byId.get(put.id)!), { ...frame(placed), w: placed.w + 10 });
    assert.deepEqual(game.presentation.boxes[zone.id], before.boxes[zone.id]);
    assert.deepEqual(game.presentation.floors, before.floors);
  }
});

test('a drawn zone keeps its box; an oversized resize cannot grow its holder', () => {
  const game = board(), [zone] = game.scene.nodes;
  game.resize(zone.id, { w: 1000, h: 800 });
  const plan = game.exactLanding({ kind: 'lambda', blueprint: true }, { zone: zone.id, layer: 0 });
  const box = { x: 400.25, y: 180.75, w: 400, h: 345 };
  const drag = { kind: 'draw', box } as const;
  assert.deepEqual(plan.land(drag).box, box);
  const { id } = plan.commit(drag);
  assert.ok(id);
  assert.deepEqual(frame(game.scene.byId.get(id)!), box);
  const before = game.presentation;
  game.resize(id, { w: 1100, h: 345 });
  assert.equal(game.presentation, before);
  const neighbor = game.exactLanding(succ, { zone: zone.id, layer: 0 }).commit({ kind: 'click', at: { x: 912, y: 380 } });
  assert.ok(neighbor.id);
  const withNeighbor = game.presentation;
  game.resize(id, { w: 520, h: 345 });
  assert.equal(game.presentation, withNeighbor);
  game.resize(id, { w: 425, h: 350 });
  assert.deepEqual(frame(game.scene.byId.get(id)!), { ...box, w: 425, h: 350 });
  assert.deepEqual(game.presentation.boxes[neighbor.id], withNeighbor.boxes[neighbor.id]);
  assert.deepEqual(game.presentation.boxes[zone.id], before.boxes[zone.id]);
  assert.deepEqual(game.presentation.floors[zone.id], before.floors[zone.id]);
});

test('a value blocks landing and refusal never grows the board', () => {
  const game = board(), [zone] = game.scene.nodes;
  const target = { zone: zone.id, layer: 0 }, before = game.presentation;
  const click = { kind: 'click', at: { x: 500, y: 250 } } as const;
  const clear = game.exactLanding(succ, target);
  assert.ok(!clear.land(click).refusal);
  const values = [{ box: { x: 500, y: 250, w: 1, h: 1 } }];
  const plan = game.exactLanding(succ, target, values);
  assert.equal(game.exactLanding(succ, target, values), plan);
  assert.notEqual(plan, clear);
  assert.ok(plan.land(click).refusal && plan.commit(click).refusal);
  assert.equal(game.presentation, before);
  game.setRange({ lower: 0, upper: 0 });
  assert.ok(clear.commit(click).refusal);
  assert.equal(game.presentation, before);
  assert.ok(!game.exactLanding(succ, target).land(click).refusal);
  game.setRange({ lower: 0, upper: 1 });
  const upper = game.exactLanding(succ, { ...target, layer: 1 });
  const gutter = { kind: 'click', at: { x: zone.w - 6, y: zone.h - 6 } } as const;
  assert.ok(upper.land(gutter).refusal && upper.commit(gutter).refusal);
  assert.equal(game.presentation, before);
});
