import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overlap } from '../tip-card.ts';
import { noteSpot } from './note-spot.ts';

const frame = { left: 0, top: 0, right: 235, bottom: 76 };
const target = { left: 30, top: 4, right: 100, bottom: 28 };
const neighbor = { left: 7, top: 32, right: 112, bottom: 58 };
const size = { w: 105, h: 31 };
const sides = ['below', 'above', 'left', 'right'] as const;

test('board note slides clear of the tags without leaving the board', () => {
  const spot = noteSpot(target, size, frame, [target, neighbor], sides);
  assert.ok(spot);
  for (const tag of [target, neighbor]) assert.equal(overlap(spot.box, tag), 0);
  assert.equal(overlap(spot.box, frame), size.w * size.h);
});

test('board note stays hidden when the remaining board has no clear spot', () => {
  assert.equal(noteSpot(target, size, { ...frame, right: 140 }, [target, neighbor], sides), undefined);
});
