import assert from 'node:assert/strict';
import test from 'node:test';
import { Shift } from '../../level.ts';
import { Game } from '../state.ts';
import type { Rect } from '../board.ts';
import { overlap } from '../tip-card.ts';
import { boardMarks } from './board-notes.ts';
import { refusalSpot } from './refusal.ts';

const box = ({ x, y, w, h }: Rect) => ({ left: x, top: y, right: x + w, bottom: y + h });

test('a refusal note beside a part keeps clear of the tags and pipes around it', () => {
  const shift = new Shift({ id: 'refusal', title: 'Refusal', intro: '', levels: [{ id: 'succ', title: 'Succ', kind: 'def',
    statement: '(n : Nat) : Nat', start: 'Nat.succ _', solution: 'Nat.succ (Nat.succ n)', allows: { constants: ['Nat.succ'] } }] });
  const game = new Game([shift]);
  game.open(0, 0, true);
  const part = game.scene.nodes.find(v => v.shape === 'block')!;
  const marks = boardMarks(game.scene).map(box), target = box(part), size = { w: 240, h: 34 };
  const frame = box(game.scene.nodes[0]);
  // Centered above or below, the note would cover the part's own tags or its pipe.
  for (const top of [target.top - 14 - size.h, target.bottom + 14]) {
    const left = (target.left + target.right - size.w) / 2;
    assert.ok(marks.some(m => overlap(m, { left, top, right: left + size.w, bottom: top + size.h })));
  }
  const spot = refusalSpot(target, size, frame, marks);
  assert.ok(spot);
  for (const m of marks) assert.equal(overlap(spot.box, m), 0);
  assert.equal(overlap(spot.box, frame), size.w * size.h);
  const along = spot.side === 'above' || spot.side === 'below' ? spot.box.left + spot.at : spot.box.top + spot.at;
  const [lo, hi] = spot.side === 'above' || spot.side === 'below' ? [target.left, target.right] : [target.top, target.bottom];
  assert.ok(along >= lo && along <= hi, 'the notch points at the part');
});
