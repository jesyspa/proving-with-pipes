import assert from 'node:assert/strict';
import test from 'node:test';
import { compactTagText } from './tag-text.ts';

test('a compacted equation keeps the arguments that tell two cases apart', () => {
  for (const [a, b] of [['false', 'false'], ['true', 'true']]) {
    const text = compactTagText(`"both true" ${a} ${b} = ${a}`, 22);
    assert.ok(text.includes(`${a} ${b}`), text);
    assert.ok([...text].length <= 22);
  }
});

test('tight labels for two applications still show a differing argument', () => {
  const name = '“long\u00a0function”';
  const one = compactTagText(`${name} false false = ${name} false false`, 23);
  const two = compactTagText(`${name} false true = ${name} true false`, 23);
  assert.notEqual(one, two);
  assert.ok(two.includes('true'));
  assert.ok([one, two].every(text => text.includes(' = ') && [...text].length <= 23));
});

test('a compacted application still drops whole arguments when they are not plain', () => {
  assert.match(compactTagText('change (f x) (g y) z w = change (f x) (g y) z w', 30), /… = .?change.*…/);
});
