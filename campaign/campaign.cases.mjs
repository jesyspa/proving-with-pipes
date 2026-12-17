import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { implicitInfo } from '../core/lean.ts';
import { leanCore } from '../core/prelude.ts';
import { PALETTES } from '../editor/app/canvas/theme.ts';
import { shiftFixtures } from '../editor/app/game-fixture.ts';
import { drawBoard, stageBoard, subjectTargets } from '../editor/app/scenes/draw.ts';
import { Shift, startMachine } from '../editor/level.ts';
import { pickedExampleLabel, readableRows } from '../editor/values.ts';
import { levelPlacements } from '../editor/level-placements.ts';
import { paletteMarks, palettePlacements } from '../editor/palette-placements.ts';
import { declareTypes } from './elaborate.mjs';
import { boardActionHighlightProblems, isGoalTask, orderProblems, paletteShapeProblems, paletteUseProblems, writingProblems } from './lints.mjs';
import { inferable, parseNoInfer } from './no-infer.mjs';
import { format, manifests, outlined } from './outline.mjs';
import { readChapter as load, readChapters, readManifest } from './read.mjs';
import { needsClosure, levelStates, needsProblems, readyShifts, reducedNeeds, shiftStates } from './needs.mjs';
import { allBeats, outlineOf, parseChapter, parseManifest } from './schema.mjs';
import { floorOf, parseSolution, parseStatement, requirements } from './solution.mjs';

const chapters = readChapters();
const sandbox = readChapters('sandbox/');
test('each manifest outlines its chapters; run node campaign/outline.mjs to update', () => {
  for (const dir of manifests) {
    const { file, manifest } = outlined(dir);
    assert.equal(readFileSync(file, 'utf8'), format(manifest), `${dir}campaign.json`);
  }
});

// Explicit argument counts of the prelude's constants.
const preludeArity = (name) => {
  const core = leanCore();
  let type;
  try { type = core.declaration(name).type; } catch { return undefined; }
  let count = 0;
  for (; type.tag === 'pi'; type = type.body) count++;
  return count - (implicitInfo(core, name)?.skip ?? 0);
};

test('shift ids are unique within each campaign', () => {
  for (const [dir, shifts] of [['', chapters], ['sandbox/', sandbox]]) {
    const seen = new Set();
    for (const { id } of shifts) {
      assert.ok(!seen.has(id), `${dir}campaign.json: repeated shift ${id}`);
      seen.add(id);
    }
  }
});

test('campaign shifts have at most 26 levels', () => {
  for (const { id, levels } of chapters) assert.ok(levels.length <= 26, `${id}: ${levels.length} levels`);
});

// Every level has an intro so the copy beside the board can connect it to the goal.
test('every campaign level has an intro', () => {
  for (const chapter of chapters) for (const level of chapter.levels) {
    assert.ok(level.intro?.trim(), `${chapter.id}/${level.id}: missing intro`);
  }
});

test('campaigns highlight newly introduced board actions once', () => {
  assert.deepEqual(boardActionHighlightProblems(chapters), []);
});

// Practice means placing a block, so a level asks the player to place at most
// one block they have not placed before.
test('first block placements are taught separately', () => {
  const practiced = new Map();
  const problems = [];
  for (const [j, chapter] of chapters.entries()) {
    const shift = new Shift(chapter);
    const seen = new Set([...needsClosure(chapters, j)].flatMap(id => [...practiced.get(id)]));
    for (const { level, placed } of palettePlacements(shift, new Set())) {
      const unfamiliar = [...placed].filter(kind => !seen.has(kind));
      if (unfamiliar.length > 1) problems.push(`${chapter.id}/${level.id}: ${unfamiliar.join(', ')}`);
      if (!level.star) for (const kind of placed) seen.add(kind);
    }
    practiced.set(chapter.id, seen);
  }
  assert.deepEqual(problems, []);
});

// The outline marks a palette block new only in the first level, in campaign
// order, that asks the player to place it. A badge on a familiar, supplied or
// unused block doesn't teach the player a move.
test('the outline marks each palette block once, where the player first places it', () => {
  const marks = paletteMarks(chapters);
  const seen = new Set();
  for (const [c, chapter] of chapters.entries()) {
    const shift = new Shift(chapter);
    for (const [i, level] of chapter.levels.entries()) {
      const placed = new Set([...levelPlacements(shift, i)].map(key => key.split(':')[0]).map(part => part === 'build' ? 'built' : part));
      for (const mark of marks[c][i]) {
        assert.ok(placed.has(mark), `${chapter.id}/${level.id}: ${mark} is marked but not placed`);
        assert.ok(!seen.has(mark), `${chapter.id}/${level.id}: ${mark} is marked twice`);
        seen.add(mark);
      }
    }
  }
  assert.ok(seen.size > 0);
});

test('palettes are complete and offer the relevant proof machines', () => {
  assert.deepEqual(chapters.flatMap((chapter) => chapter.levels.flatMap(paletteShapeProblems)), []);
});

test('the scene fixture\'s boards elaborate', () => new Shift(load('fixtures/scenes.json')).validate());

// Elaborating every scene board is nightly; reading them is cheap, so a term the
// board cannot read fails in the fast suite too.
test('every scene board reads', () => {
  for (const chapter of chapters) for (const scene of chapter.scenes ?? []) for (const [b, { board }] of allBeats(scene).entries()) {
    if (!board) continue;
    const at = `${chapter.id}.scenes (${scene.id}).beats[${b}].board`;
    assert.doesNotThrow(() => parseStatement(board.statement), `${at}.statement`);
    const term = typeof board.term === 'string' ? board.term : board.term.detached;
    assert.doesNotThrow(() => parseSolution(term), `${at}.term`);
  }
});

test('every scene subject resolves and each callout fits with a clear arrow', () => {
  // The shared shifts keep their layouts for the nightly scene checks.
  for (const shift of shiftFixtures(...readManifest().chapters, ...readManifest('sandbox/').chapters.map(file => `sandbox/${file}`))) {
    const { chapter } = shift;
    if (!chapter.scenes?.some(scene => allBeats(scene).some(beat => beat.subject))) continue;
    for (const scene of chapter.scenes) for (const beats of [scene.beats, scene.short ?? []]) for (const [i, beat] of beats.entries()) {
      if (!beat.subject) continue;
      const at = `${chapter.id}/${scene.id}/${beat.id}`;
      const board = stageBoard(beats, i);
      assert.ok(board, at);
      const anchor = shift.anchor(scene.before);
      // Only a callout needs the whole drawing, pipes included, to find its place.
      assert.doesNotThrow(() => {
        if (beat.subject.callout) assert.ok(drawBoard(shift, anchor, board, PALETTES.light, beat).calloutBox);
        else assert.ok(subjectTargets(shift, anchor, board, beat.subject).length);
      }, at);
    }
  }
});

// A theorem block from an earlier job shows that job's title, so a caption
// that lights one names it by that title rather than by what it proves: the
// player matches the caption to the block by the name they can see.
test('a caption names a lit earlier-job block by the title it shows', () => {
  for (const chapter of chapters) {
    if (!chapter.scenes?.length) continue;
    const shift = new Shift(chapter);
    const theorems = new Set([...chapter.library ?? [], ...chapter.levels].filter(({ kind }) => kind === 'theorem').map(({ id }) => id));
    for (const scene of chapter.scenes) {
      const titles = shift.jobTitles(shift.anchor(scene.before));
      for (const beat of allBeats(scene)) {
        const title = theorems.has(beat.subject?.at) && titles.get(beat.subject.at);
        if (title) assert.ok(beat.text.includes(`\`${title}\``), `${chapter.id}/${scene.id}/${beat.id}`);
      }
    }
  }
});

// Lead with the difference so examples are easy to scan even when they wrap.
const LABEL_LEAD = 20;
test('a level’s example labels lead with what distinguishes each choice', () => {
  for (const chapter of chapters) {
    const shift = new Shift(chapter);
    for (let i = 0; i < shift.length; i++) {
      const { id, statement, values = [] } = shift.level(i);
      if (values.length < 2) continue;
      const core = shift.check(i, shift.machine(i, { solution: true })).core;
      const shown = readableRows(shift, i, statement, core)
        .map((k) => pickedExampleLabel(shift, i, statement, values[k], k, core).replaceAll('`', '').slice(0, LABEL_LEAD));
      assert.equal(new Set(shown).size, shown.length, `${chapter.id}/${id}: ${shown.join(' | ')}`);
    }
  }
});

test('a broken scene fails at the field that broke it', () => {
  const read = () => JSON.parse(readFileSync(new URL('fixtures/scenes.json', import.meta.url), 'utf8'));
  const fails = (change, error) => {
    const data = read();
    change(data.scenes);
    assert.throws(() => new Shift(parseChapter(data, 'fixture')).validate(), error);
  };
  fails((s) => { s[1].before = 'nowhere'; }, /scenes\[1\] \(workshop\)\.before: expected a job of this shift or end, got nowhere/);
  fails((s) => { s[1].before = 'first_delivery'; }, /scenes\[1\] \(workshop\)\.before: a second scene before first_delivery/);
  fails((s) => { delete s[1].title; }, /scenes\[1\] \(workshop\)\.title/);
  fails((s) => { s[0].beats[2].board.term = 'p'; }, /scenes\[0\] \(opening\)\.beats\[2\]\.board\.term: This input takes/);
  fails((s) => { s[0].beats[1].board.term = { detached: 'nope' }; }, /beats\[1\]\.board: Unknown name nope/);
  fails((s) => { s[1].beats[0].board.focus = ['h']; }, /beats\[0\]\.board\.focus: unknown board field/);
  fails((s) => { s[1].beats[0].bubble = { text: 'Ports', ports: ['h'] }; }, /beats\[0\]\.bubble: unknown beat field/);
  fails((s) => { s[0].beats[0].subject = { at: 'output' }; }, /beats\[0\]\.subject\.at/);
  for (const callout of ['', `{control:${'a'.repeat(49)}}`, 'two\nlines']) {
    fails((s) => { s[1].beats[0].subject = { at: 'output', callout }; }, /beats\[0\]\.subject\.callout/);
  }
});

test('a scene with a short version names what it introduces, and the version reads', () => {
  const data = () => {
    const d = JSON.parse(readFileSync(new URL('fixtures/scenes.json', import.meta.url), 'utf8'));
    Object.assign(d.scenes[1], { introduces: 'workshop', short: [{ id: 'quick', text: 'The workshop again.', board: structuredClone(d.scenes[1].beats[0].board) }] });
    return d;
  };
  const shift = new Shift(parseChapter(data(), 'fixture'));
  shift.validate();
  const bad = (change, error) => { const d = data(); change(d.scenes[1]); assert.throws(() => parseChapter(d, 'fixture'), error); };
  bad((s) => { delete s.short; }, /\.introduces: `introduces` and `short` come together/);
  bad((s) => { delete s.introduces; }, /\.short: `introduces` and `short` come together/);
  bad((s) => { s.short = []; }, /short: expected at least one beat/);
  bad((s) => { s.short[0].id = s.beats[0].id; }, /short\[0\]\.id: duplicate beat/);
  const broken = data();
  broken.scenes[1].short[0].board.term = 'p';
  assert.throws(() => new Shift(parseChapter(broken, 'fixture')).validate(), /scenes\[1\] \(workshop\)\.short\[0\]\.board\.term: /);
});

// A key shared by one scene alone would never choose a version.
test('every key a scene introduces is shared by scenes of two shifts or one shift', () => {
  const users = new Map();
  for (const chapter of chapters) for (const scene of chapter.scenes ?? []) {
    if (scene.introduces === undefined) continue;
    users.set(scene.introduces, new Set([...users.get(scene.introduces) ?? [], `${chapter.id}/${scene.id}`]));
  }
  for (const [key, scenes] of users) assert.ok(scenes.size >= 2, `${key} is introduced by ${[...scenes]} alone`);
});

test('a goal gives the player a task, not a description of a finished board', () => {
  assert.ok(isGoalTask('Make an image with a blue square.'));
  assert.ok(isGoalTask('Prove `p ∨ q`.'));
  assert.ok(!isGoalTask('The function draws a square.'));
  assert.ok(!isGoalTask('Draw a square. The square is blue.'));
  assert.ok(!isGoalTask(''));
});

test('player text follows the writing rules, including a task for every goal', () => {
  const found = [...chapters.map((chapter) => ({ chapter, names: true })), { chapter: load('fixtures/scenes.json'), names: false }]
    .flatMap(({ chapter, names }) => writingProblems(chapter, { names }).map((problem) => ({ chapter: chapter.id, ...problem })));
  assert.deepEqual([...found, ...sandbox.flatMap((chapter) => orderProblems(chapter)
    .map((problem) => ({ chapter: chapter.id, ...problem })))], []);
});

// The animation shows values moving along pipes. A blueprint takes no values,
// since it is put on a pipe rather than used, so a scene never animates a
// board that holds one.
test('no scene animates a board that holds a blueprint', () => {
  /** @param {any} t @returns {boolean} */
  const holdsBlueprint = (t) => {
    if (!t || typeof t !== 'object') return false;
    if (t.tag === 'fun') return true;
    if (t.tag === 'app' && t.fn.tag === 'fun') {
      const args = t.args.filter((a) => !a.named);
      return args.length < t.fn.binders.length || holdsBlueprint(t.fn.body) || args.some((a) => holdsBlueprint(a.value));
    }
    return Object.values(t).some((v) => Array.isArray(v) ? v.some(holdsBlueprint) : holdsBlueprint(v));
  };
  const animated = chapters.flatMap((chapter) => (chapter.scenes ?? []).flatMap((scene) => allBeats(scene).flatMap(({ id, board }) =>
    board?.play === 'run' || board?.play === 'deliver' ? [{ at: `${chapter.id}/${scene.id}/${id}`, term: typeof board.term === 'string' ? board.term : board.term.detached }] : [])));
  assert.deepEqual(animated.filter(({ term }) => holdsBlueprint(parseSolution(term))).map(({ at }) => at), []);
  assert.equal(holdsBlueprint(parseSolution('let f := fun x => Shape.turn x; f s')), true);
  assert.equal(holdsBlueprint(parseSolution('(fun x => Shape.turn x) s')), false);
});

test('level text states what the game does instead of ordering moves', () => {
  const chapter = load('fixtures/boards.json');
  const said = (text) => {
    chapter.levels[0].intro = text;
    return orderProblems(chapter).filter(p => p.job === chapter.levels[0].id && p.field === 'intro').length;
  };
  assert.equal(said('Press {control:Make blueprint}.'), 1);
  assert.equal(said('Place a `Match` and pipe the pair to it.'), 1);
  assert.equal(said('Use the function on the shape, then use it on the result.'), 1);
  assert.equal(said('The {control:Make blueprint} button turns a block into a function.'), 0);
  assert.equal(said('Make a list of the values, then the branch’s own value.'), 1);
  assert.equal(said('This board has room. Pipe the output.\n\nThen, add a second block.'), 2);
  assert.equal(said('The `Apply` block takes a function. `turn` takes a shape.'), 0);
  assert.equal(said('Make blueprint turns a block into a function.'), 1);
});

test('references distinguish button labels, block names and ordinary prose', () => {
  const chapter = load('fixtures/boards.json');
  const job = chapter.levels[0];
  const issues = (text) => {
    job.intro = text;
    return writingProblems(chapter, { names: true }).filter(p => p.job === job.id && p.field === 'intro' && p.code?.endsWith('-reference')).map(p => p.code);
  };
  assert.deepEqual(issues('The {control:Make blueprint} button puts `turn` on a pipe so it can turn a shape.'), []);
  assert.deepEqual(issues('The control is available when you press {control:Use function}.'), []);
  assert.deepEqual(issues('The Make blueprint button puts a block on a pipe.'), ['control-reference']);
  assert.deepEqual(issues('{control:Make blueprint} puts a block on a pipe.'), ['control-reference']);
  assert.deepEqual(issues('The {control:Make blueprint} action puts a block on a pipe.'), ['control-reference']);
  assert.deepEqual(issues('An Apply block uses a function.'), ['name-reference']);
  assert.deepEqual(issues('An `Apply` block uses a function.'), []);
  assert.deepEqual(issues('Apply the function to the shape.'), []);
  assert.deepEqual(issues('The “turn” block takes a shape.'), ['name-reference']);
});

test('the command check reaches scene captions in both versions', () => {
  const chapter = load('fixtures/scenes.json');
  const scene = chapter.scenes[0];
  scene.beats[0].text = 'Connect the ports.';
  scene.short = [{ id: 'short', text: 'Draw a zone.' }];
  assert.deepEqual(orderProblems({ ...chapter, scenes: [scene] }).map(({ beat, field }) => [beat, field]), [
    [0, 'text'], [scene.beats.length, 'text'],
  ]);
});

test('the main campaign’s text avoids the words the game replaced', () => {
  const chapter = load('fixtures/boards.json');
  const said = (text) => {
    chapter.levels[0].intro = text;
    return writingProblems(chapter, { names: true }).filter(({ code }) => code === 'banned-word').map(({ code, term }) => `${code} ${term}`);
  };
  const banned = (...terms) => terms.map((term) => `banned-word ${term}`);
  assert.deepEqual(said('Add one to each item.'), banned('item'));
  assert.deepEqual(said('A solved job is a block on its socket.'), banned('job', 'socket'));
  assert.deepEqual(said('Your build uses an `Apply` block, `flag as number` and a function zone.'), banned('build', 'function zone'));
  assert.deepEqual(said('A `Build` uses a function.'), banned('Build'));
  assert.deepEqual(said('Two Builds can take the same function.'), banned('Builds'));
  assert.deepEqual(said('Wiring is done.'), banned('Wiring'));
  assert.deepEqual(said('Leave it unwired.'), banned('unwired'));
  assert.deepEqual(said('Use in place on an arm of a Π zone.'), banned('arm', 'Π zone', 'Use in place'));
});

test('player text names an input only where the board shows it', () => {
  const chapter = load('fixtures/boards.json');
  const job = chapter.levels.find(({ id }) => id === 'forall_trans');
  job.showNames = ['hp'];
  job.intro = 'Use `hp`, or `h`.';
  assert.deepEqual(writingProblems(chapter, { names: true }).filter((p) => p.code === 'hidden-name').map(({ job, term }) => [job, term]),
    [['forall_trans', 'h']]);
  assert.deepEqual(writingProblems(chapter).filter((p) => p.code === 'hidden-name'), []);
});

test('noInfer rules leave only the listed input of the listed block uninferable', () => {
  const rules = parseNoInfer(['congrArg 4', 'Self 1', 'Build 0']);
  assert.deepEqual([
    inferable(rules, 'const', 'congrArg', 4), inferable(rules, 'const', 'congrArg', 3), inferable(rules, 'const', 'Eq.refl', 4),
    inferable(rules, 'self', undefined, 1), inferable(rules, 'self', undefined, 0),
    inferable(rules, 'build', undefined, 0), inferable(rules, 'match', undefined, 0),
  ], [false, true, true, false, true, false, true]);
});

test('container discovery preserves argument order and requires four explicit inputs', () => {
  const data = load('fixtures/zones.json');
  const i = data.levels.findIndex(({ id }) => id === 'map_crate');
  assert.deepEqual(new Shift(data).zones[i].map, [
    { family: 'Crate', name: 'crate_map', first: false },
    { family: 'Option', name: 'option_map', first: true },
    { family: 'List', name: 'list_map', first: false },
  ]);
  const crateMap = data.levels.find(({ id }) => id === 'crate_map');
  crateMap.statement = '(α β : Type) (f : α → β) : Crate α → Crate β';
  crateMap.solution = 'fun box => Crate.mk (f (Crate.item box))';
  assert.throws(() => new Shift(data).validate(), /ContainerZones\/map_crate.*crate_map must have four explicit inputs/);
});

test('the solution check rejects what a floor cannot express', () => {
  const check = (statement, solution) => {
    const floor = floorOf(statement, solution);
    return requirements(floor.body, floor.docks, { arity: preludeArity, self: { name: 'self', arity: 1 } });
  };
  assert.deepEqual(check('(p q : Prop) (h : p ∨ q) : q ∨ p', 'Or.elim h Or.inr Or.inl').errors,
    ['Or.inr needs 1 arguments, got 0', 'Or.inl needs 1 arguments, got 0']);
  assert.deepEqual(check('(p : Prop) : p = p', 'rfl').errors, ['Unknown name rfl']);
  const { needs } = check('(p q : Prop) (hp : p) (h : p → q) : q ∧ (q → q)', 'And.intro (h hp) (fun x => x)');
  assert.deepEqual([needs.build, needs.lambda, needs.match, [...needs.constants]], [true, true, false, ['And.intro']]);
  const sums = check('(n : Nat) : n + 2 * n ≤ 3 * n', 'Nat.le.refl').needs;
  assert.deepEqual([sums.numerals, [...sums.constants]], [false, ['Nat.le.refl']]);
  const arithmetic = check('(n : Nat) : Nat', 'n + 2 * n').needs;
  assert.deepEqual([arithmetic.numerals, [...arithmetic.constants].sort()], [true, ['Nat.add', 'Nat.mul']]);
});

test('the solution check reads type notation in a term as the blocks it stands for', () => {
  const check = (solution) => {
    const floor = floorOf('(P : Nat → Prop) : Prop', solution);
    const { needs, errors } = requirements(floor.body, floor.docks, { arity: preludeArity });
    return { ...needs, constants: [...needs.constants].sort(), errors };
  };
  assert.deepEqual(check('∃ x, ¬P x'), check('Exists (fun x => Not (P x))'));
  assert.deepEqual(check('P 0 ∧ (P 1 ∨ P 2 = P 3)'), check('And (P 0) (Or (P 1) (Eq (P 2) (P 3)))'));
  assert.equal(check('P 0 → P 1').pi, true);
});

test('a chapter type states its types in full and uses its own parameters', () => {
  const declare = (constructors, signature = '(α : Type) : Type') =>
    declareTypes(leanCore(), [{ name: 'Box', signature, constructors }]);
  assert.throws(() => declare({ mk: '(x : _) : Box α' }), /state every type/);
  assert.throws(() => declare({ mk: '(x : α) : Box Nat' }), /own parameters/);
  declare({ mk: '(x : α) : Box α' });
});

test('a library entry copies an earlier job of its campaign, with the types it names', () => {
  for (const [c, chapter] of chapters.entries()) {
    for (const { from, id, title, kind, statement, solution } of chapter.library ?? []) {
      const at = `${chapter.id}.library ${id}`;
      const source = chapters.find((earlier) => earlier.id === from && needsClosure(chapters, c).has(from));
      assert.ok(source, `${at}: ${from} is not a shift it needs`);
      const job = source.levels.find((level) => level.id === id);
      assert.ok(job, `${at}: ${from} has no job ${id}`);
      assert.deepEqual({ title, kind, statement, solution }, { title: job.title, kind: job.kind, statement: job.statement, solution: job.solution }, at);
      for (const type of source.types ?? []) {
        if (!new RegExp(`\\b${type.name}\\b`).test(`${statement} ${solution}`)) continue;
        assert.deepEqual(chapter.types?.find(({ name }) => name === type.name), type, `${at}: declare ${type.name} as ${from} does`);
      }
    }
  }
});

test('a job uses a library entry as a built earlier job', () => {
  const shift = new Shift(parseChapter({
    id: 'Library', title: 'Library', intro: 'A shift with a library.',
    library: [
      { from: 'Earlier', id: 'double', title: 'Double', kind: 'def', statement: '(n : Nat) : Nat', solution: 'n + n' },
      { from: 'Earlier', id: 'quadruple', title: 'Quadruple', kind: 'def', statement: '(n : Nat) : Nat', solution: 'double (double n)' },
    ],
    levels: [{
      id: 'four', title: 'Four', kind: 'theorem', statement: ': quadruple 1 = 4',
      allows: { constants: ['Eq.refl', 'quadruple'], match: false, self: false, build: false, lambda: false, blueprint: false, numerals: true },
      solution: 'Eq.refl 4',
    }],
  }, 'library')).validate();
  assert.deepEqual(shift.dependencies(0), [-2, -1]);
  assert.equal(shift.length, 1);
  assert.ok(shift.solved(0, shift.check(0, shift.machine(0, { solution: true }))));
  assert.ok(!shift.solved(0, shift.check(0, shift.machine(0))));
  assert.deepEqual(paletteUseProblems(shift.chapter), []);
});

// b needs a, c needs a and b, d needs nothing, and e has no `needs`, so it needs all four.
const stub = (id, star) => ({ id, ...(star ? { star } : {}) });
const tree = [
  { id: 'a', levels: [stub('a1'), stub('a2', true)] },
  { id: 'b', needs: ['a'], levels: [stub('b1')] },
  { id: 'c', needs: ['a', 'b'], levels: [stub('c1')] },
  { id: 'd', needs: [], levels: [stub('d1')] },
  { id: 'e', levels: [stub('e1')] },
];

test('a shift without needs builds on every shift before it, and needs reach through other needs', () => {
  assert.deepEqual([...needsClosure(tree, 4)].sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual([...needsClosure(tree, 3)], []);
  assert.deepEqual([...needsClosure(tree, 2)].sort(), ['a', 'b']);
});

test('a shift is ready once the shifts it needs are complete, and stars are not required', () => {
  const open = (...done) => readyShifts(tree, (shift, id) => done.includes(id));
  assert.deepEqual(open(), [true, false, false, true, false]);
  assert.deepEqual(open('a1'), [true, true, false, true, false], 'a2 is starred');
  assert.deepEqual(open('a1', 'b1'), [true, true, true, true, false]);
  assert.deepEqual(open('a1', 'b1', 'c1', 'd1'), [true, true, true, true, true]);
  assert.deepEqual(open('a2', 'b1'), [true, false, false, true, false], 'a1 is not starred');
});

test('needs must name shifts, avoid cycles and follow the order of chapters', () => {
  assert.deepEqual(needsProblems(tree), []);
  const problems = (...needs) => needsProblems(tree.slice(0, 3).map((shift, i) => ({ ...shift, needs: needs[i] })));
  assert.equal(problems(undefined, ['zzz'])[0].code, 'unknown');
  assert.equal(problems(['b'], ['a'])[0].code, 'cycle');
  assert.equal(problems(['a'])[0].code, 'itself');
  assert.equal(problems(['c'], undefined, [])[0].code, 'order');
});

test('a board action is new only to the shifts that build on its shift', () => {
  const chapter = (id, needs) => ({ id, ...(needs ? { needs } : {}), levels: [{ id: `${id}1`, highlights: ['input'] }] });
  const problem = (chapters) => boardActionHighlightProblems(chapters).map(({ chapter }) => chapter);
  assert.deepEqual(problem([chapter('a', []), chapter('b', ['a'])]), ['b']);
  assert.deepEqual(problem([chapter('a', []), chapter('b', [])]), []);
  assert.deepEqual(problem([chapter('a', []), chapter('b', undefined)]), ['b']);
});

test('every campaign lists its shifts after the shifts they need', () => {
  assert.deepEqual([...needsProblems(chapters), ...needsProblems(sandbox)], []);
});

test('the map draws only the needs that other needs do not imply, and shifts show their state', () => {
  assert.deepEqual(reducedNeeds(tree, 2), ['b'], 'c needs a and b, and b builds on a');
  assert.deepEqual(reducedNeeds(tree, 4), ['c', 'd'], 'e needs everything before it');
  const states = (...done) => shiftStates(tree, (shift, id) => done.includes(id));
  assert.deepEqual(states(), ['ready', 'unready', 'unready', 'ready', 'unready']);
  assert.deepEqual(states('a1', 'b1'), ['done', 'done', 'ready', 'ready', 'unready']);
  assert.deepEqual(shiftStates(tree, () => false, (_, id) => id === 'c1')[2], 'started', 'even before it is ready');
  assert.deepEqual(shiftStates([{ id: 'x', levels: [stub('x1'), stub('x2')] }], (_, id) => id === 'x1'), ['started']);
});

test('a job is ready once the shifts its shift needs and the jobs before it are solved', () => {
  const two = [{ id: 'a', needs: [], levels: [stub('a1'), stub('a2', true), stub('a3'), stub('a4')] }, { id: 'b', needs: ['a'], levels: [stub('b1')] }];
  const states = (c, done, begun = []) => levelStates(two, c, (_, id) => done.includes(id), (_, id) => begun.includes(id));
  assert.deepEqual(states(0, []), ['ready', 'unready', 'unready', 'unready']);
  assert.deepEqual(states(0, ['a1']), ['done', 'ready', 'ready', 'unready'], 'a starred job holds nothing up');
  assert.deepEqual(states(0, [], ['a3']), ['ready', 'unready', 'started', 'unready']);
  assert.deepEqual(states(1, []), ['unready']);
  assert.deepEqual(states(1, ['a1', 'a3', 'a4']), ['ready']);
});

test('a shift may name its track, programs or proofs, and the outline copies it', () => {
  const chapter = (track) => ({ id: 'a', title: 'A', intro: 'i', ...(track ? { track } : {}), levels: [{ id: 'a1', title: 'One', kind: 'theorem', statement: 'True', solution: 'trivial', allows: { constants: [] } }] });
  const parsed = (track) => parseChapter(chapter(track), 'a.json');
  assert.equal(parsed().track, undefined);
  assert.equal(parsed('proofs').track, 'proofs');
  assert.throws(() => parsed('theory'), /programs.*proofs/);
  assert.equal(outlineOf(parsed('proofs')).track, 'proofs');
  assert.equal('track' in outlineOf(parsed()), false);
  const manifest = (track) => ({ title: 'T', chapters: ['a.json'], outline: [{ id: 'a', title: 'A', ...(track ? { track } : {}), levels: [{ id: 'a1', title: 'One' }] }] });
  assert.equal(parseManifest(manifest('proofs')).outline[0].track, 'proofs');
  assert.throws(() => parseManifest(manifest('x')), /track/);
});

test('every level names the parts of a list case h and t, as the scenes do', () => {
  for (const chapter of chapters) {
    for (const level of chapter.levels) {
      for (const source of [level.start, level.solution].filter((s) => typeof s === 'string')) {
        for (const [, front, rest] of source.matchAll(/\| List\.cons (\S+) (\S+) =>/g)) {
          // A case inside another list case primes its names, to keep both in reach.
          assert.ok(/^(h'?|_)$/.test(front), `${level.id}: front is ${front}`);
          assert.ok(/^(t'?|_)$/.test(rest), `${level.id}: rest is ${rest}`);
        }
      }
    }
  }
});
