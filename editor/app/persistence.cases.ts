import assert from 'node:assert/strict';
import test from 'node:test';
import { readChapter, readManifest } from '../../campaign/read.mjs';
import { deferredGame, shiftFixtures } from './game-fixture.ts';
import { SaveStore } from './persistence.ts';

// A saved board is the record of an edit, so saves from before the progress marks count too.
test('a level counts as started from its first edit, not from being looked at or restarted', () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
  const [shift] = shiftFixtures(readManifest().chapters[0]);
  const game = deferredGame([shift], storage);
  game.open(0, 0);
  game.restart();
  assert.notEqual(game.levelStates(0)[0], 'started');
  game.arrange();
  const reopened = deferredGame([shift], storage);
  reopened.open(0, 0);
  reopened.restart();
  assert.equal(reopened.levelStates(0)[0], 'started');
});

test('the note on ? stays with the job that first showed it', () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
  const store = new SaveStore(storage, 'c');
  assert.ok(store.unknownNoteFits(['t', 'first']));
  store.markUnknownNote(['t', 'first']);
  store.markUnknownNote(['t', 'second']);
  for (const opened of [store, new SaveStore(storage, 'c')]) {
    assert.ok(opened.unknownNoteFits(['t', 'first']));
    assert.ok(!opened.unknownNoteFits(['t', 'second']));
  }
});

// A note on the board explains something new, so it leaves at the first edit and stays away.
test('every note on input names is gone once the player edits the board', () => {
  const files = readManifest().chapters.filter((file: string) => readChapter(file).levels.some((l: { nameNote?: boolean }) => l.nameNote));
  assert.ok(files.length);
  for (const shift of shiftFixtures(...files)) {
    const i = shift.chapter.levels.findIndex((l) => l.nameNote);
    const game = deferredGame([shift]);
    game.open(0, i);
    assert.ok(game.nameNoteShows());
    assert.notEqual(game.levelStates(0)[i], 'started');
    const block = shift.machine(i, { solution: true }).nodes.find((n) => n.kind === 'const')!;
    assert.equal(game.place({ kind: 'const', name: block.name }, game.machine.nodes[0].id), undefined);
    assert.ok(!game.nameNoteShows());
    assert.equal(game.levelStates(0)[i], 'started');
    game.undo();
    assert.ok(!game.nameNoteShows());
  }
});
