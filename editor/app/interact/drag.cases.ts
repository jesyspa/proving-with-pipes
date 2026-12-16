import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { deferredGame } from '../game-fixture.ts';
import { Shift } from '../../level.ts';
import type { Ctx, View } from '../view.ts';
import { setupBoard } from './drag.ts';
import { DRAG_DISTANCE, pastDragDistance } from './gesture.ts';

test('click and drag share a screen-distance boundary', () => {
  assert.equal(pastDragDistance(DRAG_DISTANCE, 0), false);
  assert.equal(pastDragDistance(DRAG_DISTANCE, 1), true);
  assert.equal(pastDragDistance(3, 4), false);
});

// Like a DOM event, this keeps its fields on the prototype, so a copy loses them.
class Release {
  #x: number; #y: number;
  constructor(x: number, y: number) { this.#x = x; this.#y = y; }
  get clientX() { return this.#x; }
  get clientY() { return this.#y; }
  get shiftKey() { return true; }
}

// The page-wide listeners the board follows the pointer with.
function page(t: TestContext, elementFromPoint: () => object | null) {
  const { document, addEventListener } = globalThis;
  let move: (e: object) => void = () => {};
  globalThis.addEventListener = ((type: string, listener: typeof move) => { if (type === 'pointermove') move = listener; }) as typeof addEventListener;
  globalThis.document = { elementFromPoint, documentElement: { addEventListener() {} }, querySelector: () => null, querySelectorAll: () => [] } as unknown as Document;
  t.after(() => Object.assign(globalThis, { document, addEventListener }));
  return (clientX: number, clientY: number) => move({ clientX, clientY, pointerType: 'mouse' });
}

const controls = new Shift({ id: 'drag', title: 'Drag', intro: '', levels: [{
  id: 'fill', title: 'Fill', kind: 'def', statement: ': Nat', start: 'Nat.succ _', solution: 'Nat.succ 0',
  allows: { constants: ['Nat.succ'], numerals: true, lambda: true },
}] });

function openControls() {
  const game = deferredGame([controls]);
  game.open(0, 0, true);
  return game;
}

test('a palette drop refuses to cover a socket tag and leaves the tool armed', t => {
  const game = openControls();
  const svg = { clientWidth: 1280, clientHeight: 800, addEventListener() {}, contains: () => true, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const view = { camera: { x: 0, y: 0, scale: 1 }, placing: { kind: 'const', name: '0' }, feeding: null, carry: { raise: 0, at: null } } as unknown as View;
  page(t, () => null);
  const board = setupBoard({ game, view, svg, draw() {}, refresh() {} } as unknown as Ctx, () => false);
  const part = game.scene.nodes.find(v => v.node.kind === 'const' && v.node.name === 'Nat.succ')!;
  const empty = part.plugs.find(p => p.socket?.kind === 'arg')!;
  assert.ok(empty.wireable && !empty.wired && empty.pill && empty.at.x - empty.pill.x > 13);
  const before = game.machine;
  // The end of the socket's tag, further from its port than the port reaches.
  const x = empty.pill!.x + 1, y = empty.pill!.y + empty.pill!.h / 2;
  board.drop(new Release(x, y));
  assert.equal(game.machine, before);
  assert.ok(view.placing && game.message);
});

test('palette drop and board click use the same fit; only zones can draw a size', t => {
  const game = openControls();
  const on = new Map<string, (e: object) => void>();
  const svg = { clientWidth: 1280, clientHeight: 800, addEventListener: (type: string, l: (e: object) => void) => void on.set(type, l),
    contains: () => true, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {} };
  const view = { camera: { x: 0, y: 0, scale: 1 }, placing: { kind: 'lambda' }, feeding: null, carry: { raise: 0, at: null } } as unknown as View;
  page(t, () => null);
  const { cancelAnimationFrame } = globalThis;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => Object.assign(globalThis, { cancelAnimationFrame }));
  const board = setupBoard({ game, view, svg, draw() {}, refresh() {} } as unknown as Ctx, () => false);
  const gesture = (clientX: number, clientY: number, dx = 0, dy = 0) => {
    const e = { clientX, clientY, button: 0, pointerId: 1, shiftKey: false, target: {}, preventDefault() {} };
    on.get('pointerdown')!(e);
    on.get('pointerup')!({ ...e, clientX: clientX + dx, clientY: clientY + dy });
  };
  game.resize(game.scene.nodes[0].id, { w: 1200, h: 950 });
  const root = game.scene.nodes[0], x = root.x + 70, y = root.y + root.h / 2;
  const count = game.machine.nodes.length;
  const made = () => {
    assert.ok(game.machine.nodes[count], game.message);
    return game.scene.byId.get(game.machine.nodes[count].id)!;
  };
  board.drop(new Release(x, y));
  assert.ok(game.machine.nodes.length > count);
  const natural = made();
  assert.equal(natural.kind, 'lambda');
  game.undo();
  view.placing = { kind: 'lambda' };
  gesture(x, y, 1);
  assert.equal(made().w, natural.w);
  assert.equal(made().h, natural.h);
  game.undo();
  view.placing = { kind: 'lambda' };
  const w = natural.w + 20, h = natural.h + 20;
  gesture(x, y, w, h);
  assert.deepEqual([made().x, made().y, made().w, made().h], [x, y, w, h]);
  game.undo();
  view.placing = { kind: 'const', name: 'Nat.succ' };
  gesture(x + 70, y, 400, 270);
  assert.ok(made().w < 400 && made().h < 270);
  assert.equal(made().x + made().w / 2, x + 70);
});
