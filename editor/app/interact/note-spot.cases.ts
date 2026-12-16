import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overlap } from '../tip-card.ts';
import { noteSpot } from './note-spot.ts';

const size = { w: 105, h: 31 };
const sides = ['below', 'above', 'left', 'right'] as const;

test('a teaching note can slide past a neighboring tag while still reaching its target', () => {
  const frame = { left: 0, top: 0, right: 235, bottom: 76 };
  const target = { left: 30, top: 4, right: 100, bottom: 28 };
  const neighbor = { left: 7, top: 32, right: 80, bottom: 58 };
  const spot = noteSpot(target, size, frame, [target, neighbor], ['below']);
  assert.ok(spot);
  for (const tag of [target, neighbor]) assert.equal(overlap(spot.box, tag), 0);
  assert.equal(overlap(spot.box, frame), size.w * size.h);
  assert.ok(spot.box.left + spot.at >= target.left && spot.box.left + spot.at <= target.right);
});

test('a note can reach its tag from outside a tight board without covering a panel', () => {
  const board = { left: 0, top: 0, right: 215, bottom: 51 };
  const page = { ...board, right: 330 };
  const target = { left: 145, top: 20, right: 210, bottom: 44 };
  const neighbor = { left: 30, top: 0, right: 140, bottom: 51 };
  const picker = { left: 200, top: 0, right: 330, bottom: 16 };
  const taken = [target, neighbor, picker];
  assert.equal(noteSpot(target, size, board, taken, sides), undefined);
  assert.ok(noteSpot(target, size, page, taken, sides));
  assert.equal(noteSpot(target, size, page, [...taken, { ...picker, bottom: 32 }], sides), undefined);
});
