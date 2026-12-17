import assert from 'node:assert/strict';
import test from 'node:test';
import { curriculum, curriculumProblems } from './curriculum.mjs';
import { readChapters } from './read.mjs';

const chapters = readChapters();

// Text that still breaks a curriculum rule, waiting for its topic's rewrite.
// A rewrite removes its entries; never add one.
const pending = new Set([
]);

// A level or scene uses only what the player has met: the text says what
// happens in the game's own terms rather than a workshop story's, a game word
// comes from a topic the player has finished or is playing, and the first board
// that shows a type names it in its text.
test('campaign text uses only words and types the player has met', () => {
  const found = curriculumProblems(chapters);
  assert.deepEqual(found.filter((p) => !pending.has(p)), []);
  assert.deepEqual([...pending].filter((p) => !found.includes(p)), [], 'remove fixed entries from pending');
});

test('the curriculum check finds story words, unmet game words and unnamed types', () => {
  const copy = structuredClone(chapters);
  const functions = copy.find(({ id }) => id === 'Functions');
  const products = copy.find(({ id }) => id === 'Products');
  functions.levels[0].intro = 'The cutter sends a proof to the output.';
  const pairs = products.scenes.find(({ id }) => id === 'pairs');
  pairs.title = 'Look';
  for (const beat of pairs.beats) Object.assign(beat, { text: 'Look at this.' }, beat.subject && { subject: { ...beat.subject, callout: 'This' } });
  const kinds = curriculumProblems(copy).map((p) => p.split(': ')[1]).filter((p) => !pending.has(p));
  for (const kind of ['story-word cutter', 'unmet-term proof', 'unnamed-type Prod']) assert.ok(kinds.includes(kind), kind);
});

// The Products structure is called by the name the board shows on it. “Copies”
// is a different idea, how many times a value repeats, so calling the
// structure that leaves the player looking for something the board does not
// show.
test('Products text never calls its structure copies', () => {
  const products = curriculum(chapters).find(({ id }) => id === 'Products');
  assert.ok(products);
  const said = products.steps.flatMap(({ text }) => text).filter(({ text }) => /\bcop(?:y|ies)\b/i.test(text)).map(({ where }) => where);
  assert.deepEqual(said, []);
});

test('the curriculum lists each topic in play order, with scenes before their levels', () => {
  const model = curriculum(chapters);
  assert.deepEqual(model.map(({ id }) => id), chapters.map(({ id }) => id));
  for (const [j, { steps }] of model.entries()) {
    const { levels, scenes = [] } = chapters[j];
    assert.deepEqual(steps.filter((s) => s.kind === 'level').map((s) => s.id), levels.map((l) => l.id));
    for (const scene of scenes) {
      const at = steps.findIndex((s) => s.kind === 'scene' && s.id === scene.id);
      const next = scene.before === 'end' ? steps.length : steps.findIndex((s) => s.kind === 'level' && s.id === scene.before);
      assert.ok(at >= 0 && at < next, `${chapters[j].id}/${scene.id}`);
    }
  }
});
