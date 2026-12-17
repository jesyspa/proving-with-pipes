import assert from 'node:assert/strict';
import test from 'node:test';
import { toScreen } from '../camera.ts';
import { floorCamera } from '../canvas/framing.ts';
import type { Ctx } from '../view.ts';
import { offscreenCue, setupToolbar } from './toolbar.ts';

function board(clientWidth: number, clientHeight: number, clear = { left: 0, right: 0, top: 0, bottom: 0 }) {
  const svg = { clientWidth, clientHeight, getBoundingClientRect: () => ({ left: 20, top: 40 }) };
  const scene = { range: { lower: 0, upper: 0 }, nodes: [{ x: 10, y: 20, w: 600, h: 400, plugs: [] }] };
  const view = { camera: { x: 0, y: 0, scale: 1 } };
  const ctx = { game: { scene }, svg, view, draw() {} } as unknown as Ctx;
  const el = { querySelector: () => ({}) } as unknown as HTMLElement;
  return { toolbar: setupToolbar(ctx, el, () => {}, () => clear), svg, view, scene: ctx.game.scene };
}

test('opening fits smaller frames but never magnifies a board to fill a large frame', () => {
  const { toolbar, svg, view } = board(1600, 1000);
  toolbar.frame();
  assert.equal(view.camera.scale, 1);
  assert.deepEqual(toScreen(view.camera, 310, 220), { x: 800, y: 500 });
  toolbar.fit();
  assert.ok(view.camera.scale > 1, 'manual Fit can still enlarge the board');

  svg.clientWidth = 400;
  svg.clientHeight = 600;
  toolbar.frame();
  assert.ok(view.camera.scale < 1);
  const right = toScreen(view.camera, 610, 220).x;
  assert.ok(right > 380 && right < 400, 'the board uses the narrow frame without clipping');
});

test('a dense opening keeps the floor entrance readable, while Fit shows the full board', () => {
  const { toolbar, view, scene } = board(850, 700);
  const root = scene.nodes[0];
  Object.assign(root, { w: 2400, h: 1800 });
  root.plugs.push({ layer: 0, outlet: { kind: 'port', port: 'p' }, pill: { x: 1430, y: 30, w: 100, h: 20 } } as typeof root.plugs[number]);
  toolbar.frame();
  const open = view.camera;
  assert.ok(open.scale > 0.8);
  assert.deepEqual(toScreen(open, 1480, root.y), { x: 425, y: 8 });
  toolbar.fit();
  assert.ok(view.camera.scale < open.scale);
  for (const [x, y] of [[root.x, root.y], [root.x + root.w, root.y + root.h]]) {
    const p = toScreen(view.camera, x, y);
    assert.ok(p.x >= 0 && p.x <= 850 && p.y >= 0 && p.y <= 700);
  }
});

test('changing the viewport does not reframe a fitted board', () => {
  const { toolbar, svg, view } = board(820, 600);
  toolbar.frame();
  const camera = view.camera;
  svg.clientWidth = 350;
  svg.clientHeight = 250;
  toolbar.resize();
  assert.deepEqual(view.camera, camera);
});

test('a fit made without a measurable SVG completes once when it is visible', () => {
  const { toolbar, svg, view, scene } = board(820, 0);
  toolbar.frame();
  const hidden = view.camera;
  svg.clientWidth = 700;
  toolbar.resize();
  assert.deepEqual(view.camera, hidden);
  svg.clientHeight = 350;
  toolbar.resize();
  assert.deepEqual(view.camera, floorCamera(scene, 700, 350));
  svg.clientHeight = 550;
  toolbar.resize();
  assert.deepEqual(view.camera, floorCamera(scene, 700, 350));
});

test('a scene handoff keeps the floor in place, moving or shrinking it only to clear the panels', () => {
  const { toolbar, svg, view } = board(1000, 800, { left: 60, right: 80, top: 50, bottom: 20 });
  const pose = { floor: { x: 0, y: 0, w: 600, h: 400 }, center: { x: 550, y: 440 }, scale: 1 };
  const center = () => toScreen(view.camera, 310, 220);
  toolbar.frame(pose);
  assert.equal(view.camera.scale, pose.scale);
  assert.deepEqual(center(), { x: 530, y: 400 }); // SVG has a screen offset.

  toolbar.frame({ ...pose, center: { ...pose.center, x: 750 } });
  assert.equal(view.camera.scale, pose.scale);
  assert.equal(center().y, 400);
  assert.equal(toScreen(view.camera, 610, 220).x, 912); // Right panel's clearance.

  toolbar.frame({ ...pose, scale: 0.8 });
  assert.equal(view.camera.scale, 0.8);
  assert.deepEqual(center(), { x: 530, y: 400 });

  svg.clientWidth = 740;
  toolbar.frame(pose);
  assert.ok(view.camera.scale < pose.scale);
  assert.ok(Math.abs(toScreen(view.camera, 10, 20).x - 68) < 1e-8);
  assert.ok(Math.abs(toScreen(view.camera, 610, 420).x - 652) < 1e-8);
  assert.ok(Math.abs(center().y - 400) < 1e-8);
});

test('a scene with a different floor opens the level at its normal Fit scale and position', () => {
  const { toolbar, view } = board(1000, 800, { left: 60, right: 80, top: 50, bottom: 20 });
  toolbar.frame();
  const direct = view.camera;
  toolbar.frame({ floor: { x: 0, y: 0, w: 1200, h: 820 }, center: { x: 550, y: 330 }, scale: 0.6 });
  assert.deepEqual(view.camera, direct);
});

test('a cue points toward a board left out of the open part of the view', () => {
  const scene = { nodes: [{ x: 0, y: 0, w: 660, h: 500 }] } as unknown as Parameters<typeof offscreenCue>[0];
  const clear = { left: 200, right: 300, top: 50, bottom: 60 };
  const cue = (x: number, y: number) => offscreenCue(scene, { x, y, scale: 1 }, 1280, 720, clear);
  assert.equal(cue(-250, -80), null);
  // Only a sliver behind the right-hand panels remains.
  const right = cue(-960, -80)!;
  assert.ok(right.x > 590 && right.x < 980 && Math.abs(right.angle) < .1);
  const above = cue(-250, 900)!;
  assert.ok(above.y < 100 && above.angle < -1.4 && above.angle > -1.7);
});
