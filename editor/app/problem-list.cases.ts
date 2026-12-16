import assert from 'node:assert/strict';
import test from 'node:test';
import { addBlock, addWire, removeWire } from '../edit.ts';
import { readChapter } from '../../campaign/read.mjs';
import { Shift } from '../level.ts';
import { assignLayers } from './layers.ts';
import type { Machine, Socket } from '../graph.ts';
import { rootOf, samePort } from '../graph.ts';
import { portLayerKey } from './layers.ts';
import { gameProblems, problemList } from './problem-list.ts';
import { plainText } from '../../campaign/text.mjs';
import { deferredGame, shiftFixtures } from './game-fixture.ts';
import type { Game } from './state.ts';

test('a block on a function socket is the only mistake reported, and an input a Match split is not offered', () => {
  const shift = new Shift(readChapter('fixtures/boards.json'));
  const i = shift.index.get('append_nil')!, machine = shift.machine(i);
  const both = machine.nodes.find((n) => n.kind === 'const' && n.name === 'congrArg')!;
  assert.ok(both.kind === 'const');
  const [front] = addBlock(machine, { kind: 'const', name: 'List.cons' }, both.zone);
  addWire(machine, { node: front, port: { kind: 'out' } }, { node: both.id, port: { kind: 'arg', index: 4 } });
  const result = shift.check(i, machine), { analysis } = result.machines.at(-1)!;
  const { entries } = problemList({ core: result.core, machine, analysis, problems: analysis.errors,
    layers: assignLayers(machine, analysis), wireLayers: new Map(), solved: false, blueprintAllowed: true });
  const errors = entries.filter((e) => e.kind === 'error');
  assert.equal(errors.length, 1);
  assert.notEqual(errors[0].text, plainText(errors[0].text));
  const mismatch = analysis.errors.find((e) => e.playerText);
  assert.ok(mismatch);
  assert.equal(plainText(mismatch.playerText!), mismatch.message);
  assert.ok(entries.every((e) => e.kind !== 'gap' || !e.sources.length));
});
