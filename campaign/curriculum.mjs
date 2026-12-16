// @ts-check
// The curriculum model: what the player meets at each level and scene, in play
// order. A topic starts from what its needs-closure taught. Each step adds
// blocks the player places (a Match counts once per shape it opens, such as
// `match:Prod`), types a board shows, game words the text uses, and controls.
// The whole-campaign checks in `curriculum.cases.mjs` read this model; run
// `node campaign/curriculum.mjs` for the table, and see `curriculum.md` for
// the plan built on it.
import { palettePlacements } from '../editor/palette-placements.ts';
import { Shift } from '../editor/level.ts';
import { behaviorGoal, proofReading } from './behavior-goals.mjs';
import { controlIntroductions } from './control-features.mjs';
import { prose } from './lints.mjs';
import { needsClosure } from './needs.mjs';
import { readChapters } from './read.mjs';

/** @typedef {import('./schema.mjs').Chapter} Chapter */
/** @typedef {import('./schema.mjs').Scene} Scene */
/** @typedef {import('./schema.mjs').Level} Level */

// Words from a workshop story that the game does not show. Text says what
// happens in the game's own terms (blocks, pipes, ports, values, Match, cases,
// types) instead. Words kept because they name what the board shows: the type
// names `Batch`, `Design` and `Box`, block labels such as paint, stack and
// turn, values such as red and arrow, "label" for a block's or port's text,
// and the Blocks panel.
export const storyWords = /** @type {const} */ ([
  /\bstations?\b/i, /\bsort(?:er|ers|ing)\b/i, /\bcutters?\b/i, /\bprint(?:er|ers|s|ed|ing)?\b/i, /\bcustomers?\b/i,
  /\btrays?\b/i, /\bboxes\b|\bbox\b(?!`)/, /\bbatch(?:es)?\b/, /\bdesigns?\b/, /(?<!\b(?:[Ii]n|[Rr]everse|[Tt]hat|[Ee]ither|[Ss]ame|[Aa]ny|[Tt]his|[Oo]riginal) )\borders?\b(?! of\b)/,
  /\bcounters?\b/i, /\binks?\b/i, /\bsignals?\b/i, /\brequests?\b/i, /\brepl(?:y|ies)\b/i, /\bshipments?\b/i,
  /\bdepartments?\b/i, /\binspect(?:or|ors|ion|ions)\b/i, /\bsensors?\b/i, /\blamps?\b/i, /\bgates?\b/i, /\bbelts?\b/i,
  /\bdisplays?\b/i, /\breadings?\b/i, /\breports?\b/i, /\bpiles?\b/i, /\bstock\b/i, /\bworkshops?\b/i, /\bfactor(?:y|ies)\b/i,
  /\bworkers?\b/i, /\bcrates?\b/i, /\bshipp(?:ed|ing)\b/i
]);

// Game words the text relies on, with the topic whose levels or scenes teach
// them. A topic uses a word only if it teaches the word or builds on a topic
// that does. "Sum" is plain English for an addition, so the check leaves it out.
export const gameTerms = /** @type {const} */ ([
  ['zone', /\bzones?\b/i, 'Functions'],
  ['blueprint', /\bblueprints?\b/i, 'Functions'],
  ['Apply', /\bApply\b/, 'Functions'],
  ['pair', /\bpairs?\b/i, 'Products'],
  ['field', /\bfields?\b/i, 'Products'],
  ['structure', /\bstructures?\b/i, 'Products'],
  ['Match', /\bMatch(?:es)?\b/, 'Products', 'Sums'],
  ['case', /\bcases?\b/i, 'Products', 'Sums'],
  ['constructor', /\bconstructors?\b/i, 'InductiveTypes'],
  ['Self', /\bSelf\b/, 'NaturalNumbersAndRecursion'],
  ['type input', /\btype inputs?\b/i, 'Polymorphism'],
  ['proposition', /\bpropositions?\b/i, 'PropositionalLogic'],
  ['proof', /\bproofs?\b|\bprove[sd]?\b/i, 'PropositionalLogic'],
]);

// How a board shows each type, and how text can name it. A named type is shown
// and named by its name; text may also use the plain word for it.
/** @type {Record<string, { shown: RegExp, said: RegExp }>} */
const notation = {
  Prod: { shown: /×/, said: /×|\bpairs?\b/i },
  Sum: { shown: /⊕/, said: /⊕|\bsums?\b/i },
  Nat: { shown: /\bNat\b|\d/, said: /\bNat\b|\bnumbers?\b/i },
  Bool: { shown: /\bBool\b/, said: /\bBool\b|\btrue\b|\bfalse\b/i },
  And: { shown: /∧/, said: /∧|\band\b/i },
  Or: { shown: /∨/, said: /∨|\bor\b/i },
  Not: { shown: /¬/, said: /¬|\bnot\b/i },
  Iff: { shown: /↔/, said: /↔|\bif and only if\b/i },
  Exists: { shown: /∃/, said: /∃|\bsome\b|\bexists?\b/i },
  Forall: { shown: /∀/, said: /∀|\bevery\b|\bany\b|\ball\b/i },
  Eq: { shown: /(?<![<>:≤])=(?!>)/, said: /=|\bequals?\b|\bsame\b/i },
  Prop: { shown: /\bProp\b/, said: /\bProp\b|\bpropositions?\b/i },
  Type: { shown: /\bType\b/, said: /\bType\b|\btypes?\b/i },
};
const named = ['Unit', 'Option', 'List', 'False', 'True'];

/** The types a statement shows. @param {string} statement @param {Iterable<string>} chapterTypes */
export function typesShown(statement, chapterTypes) {
  const shown = Object.entries(notation).filter(([, { shown }]) => shown.test(statement)).map(([t]) => t);
  for (const t of [...named, ...chapterTypes]) if (new RegExp(String.raw`\b${t}\b`).test(statement)) shown.push(t);
  return shown;
}
/** Whether text names a type. @param {string} text @param {string} type */
const says = (text, type) => (notation[type]?.said ?? new RegExp(String.raw`\b${type}\b`, 'i')).test(text);

/** Player text as written, with `code` and {control:labels}. @typedef {{ where: string, text: string }} Said */
// Words in prose, outside code spans, which name what the board shows.
/** @param {string} text */
const words = (text) => prose(text.replace(/`(?:\\.|[^`\\])*`/g, '…'));

/** The player text of a level, in the order the player reads it. @param {Chapter} chapter @param {Level} level @returns {Said[]} */
function levelText(chapter, level) {
  const at = `${chapter.id}/${level.id}`;
  return [
    ['title', level.title], ['intro', level.intro],
    ['goal', level.kind === 'theorem' ? proofReading(chapter.id, level.id) : behaviorGoal(chapter.id, level.id)],
    ...(level.exampleLabels ?? []).map((label) => /** @type {const} */ (['exampleLabels', label])), ['outro', level.outro],
  ].filter(([, text]) => text).map(([field, text]) => ({ where: `${at}/${field}`, text: String(text) }));
}
/** @param {Chapter} chapter @param {Scene} scene @returns {Said[]} */
function sceneText(chapter, scene) {
  const at = `${chapter.id}/${scene.id}`;
  return [
    ...(scene.title ? [{ where: `${at}/title`, text: scene.title }] : []),
    ...scene.beats.flatMap((beat) => [
      { where: `${at}/${beat.id}`, text: beat.text },
      ...(beat.subject?.callout ? [{ where: `${at}/${beat.id}/callout`, text: beat.subject.callout }] : []),
    ]),
  ];
}

/**
 * @typedef {{
 *   kind: 'scene' | 'level', id: string, star: boolean, text: Said[],
 *   placed: string[], newPlaced: string[], matchShapes: string[], newTypes: string[], newTerms: string[],
 *   newControls: string[], marked: string[],
 * }} Step
 * @typedef {{ placed: Set<string>, types: Set<string>, terms: Set<string>, controls: Set<string> }} Known
 */

/** The family a Match opens, read from its first case. @param {import('../core/machine.ts').Machine} m */
const matchShapes = (m) => m.nodes.flatMap((n) => {
  if (n.kind !== 'match') return [];
  const arm = m.nodes.find((a) => a.kind === 'arm' && a.match === n.id);
  const ctor = arm && 'ctor' in arm ? String(arm.ctor) : '';
  return [`match:${ctor.slice(0, ctor.lastIndexOf('.')) || 'no cases'}`];
});

/**
 * Each topic's steps in play order: a scene comes just before the level it
 * names in `before`, and an `end` scene after the last level.
 * @param {readonly Chapter[]} chapters
 */
export function curriculum(chapters) {
  /** @type {Map<string, Known>} */
  const after = new Map();
  return chapters.map((chapter, j) => {
    const shift = new Shift(chapter);
    /** @type {Known} */
    const known = { placed: new Set(), types: new Set(), terms: new Set(), controls: new Set() };
    for (const id of needsClosure(chapters, j)) for (const [k, s] of Object.entries(after.get(id) ?? {})) for (const x of s) known[/** @type {keyof Known} */ (k)].add(x);
    const chapterTypes = (chapter.types ?? []).map((t) => t.name);
    const controls = controlIntroductions(chapter);
    const placements = [...palettePlacements(shift, new Set())];
    /** @type {Step[]} */
    const steps = [];
    /** @param {Omit<Step, 'newTypes' | 'newTerms'>} step @param {string[]} statements */
    const add = (step, statements) => {
      const all = step.text.map(({ text }) => text).join('\n');
      const said = words(all);
      const types = statements.flatMap((s) => typesShown(s, chapterTypes));
      const terms = gameTerms.filter(([, re]) => re.test(said)).map(([t]) => t);
      steps.push({ ...step, newTypes: [...new Set(types)].filter((t) => !known.types.has(t)), newTerms: terms.filter((t) => !known.terms.has(t)) });
      for (const t of types) known.types.add(t);
      for (const t of terms) known.terms.add(t);
    };
    const scenes = chapter.scenes ?? [];
    /** @param {Scene} scene */
    const scene = (scene) => add({
      kind: 'scene', id: scene.id, star: false, text: sceneText(chapter, scene),
      placed: [], newPlaced: [], matchShapes: [], newControls: [], marked: [],
    }, scene.beats.flatMap((b) => (b.board ? [b.board.statement] : [])));
    chapter.levels.forEach((level, i) => {
      for (const s of scenes.filter((s) => s.before === level.id)) scene(s);
      const shapes = matchShapes(shift.machine(i, { solution: true, locked: true }));
      const placed = [...new Set([...placements[i].placed].flatMap((p) => (p === 'match' ? shapes : [p])))];
      const newControls = Object.entries(controls).filter(([c, at]) => at === i && !known.controls.has(c)).map(([c]) => c);
      add({
        kind: 'level', id: level.id, star: !!level.star, text: levelText(chapter, level),
        placed, newPlaced: placed.filter((p) => !known.placed.has(p)), matchShapes: shapes, newControls, marked: level.highlights ?? [],
      }, [level.statement]);
      if (!level.star) for (const p of placed) known.placed.add(p);
      for (const c of newControls) known.controls.add(c);
    });
    for (const s of scenes.filter((s) => s.before === 'end')) scene(s);
    after.set(chapter.id, known);
    return { id: chapter.id, steps };
  });
}

/**
 * Where the campaign uses what the player has not met. Each problem is a
 * string `Topic/step/field: code detail`, so a list of known problems can
 * name them.
 * @param {readonly Chapter[]} chapters
 */
export function curriculumProblems(chapters, model = curriculum(chapters)) {
  const ids = chapters.map((c) => c.id);
  /** @type {string[]} */
  const problems = [];
  model.forEach(({ id, steps }, j) => {
    const reach = new Set([id, ...needsClosure(chapters, j)]);
    for (const step of steps) {
      for (const { where, text: raw } of step.text) {
        const text = words(raw);
        for (const word of storyWords) {
          const hit = text.match(word);
          if (hit) problems.push(`${where}: story-word ${hit[0].toLowerCase()}`);
        }
        for (const [term, re, ...topics] of gameTerms) {
          if (!topics.some((t) => reach.has(t) || !ids.includes(t)) && re.test(text)) problems.push(`${where}: unmet-term ${term}`);
        }
      }
      const all = step.text.map(({ text }) => text).join('\n');
      for (const type of step.newTypes) if (!says(all, type)) problems.push(`${id}/${step.id}: unnamed-type ${type}`);
    }
  });
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = (/** @type {readonly string[]} */ a) => (a.length ? a.join(', ') : '–');
  for (const { id, steps } of curriculum(readChapters())) {
    console.log(`\n## ${id}\n\n| step | places (new) | types (new) | words (new) | controls (new) |\n|---|---|---|---|---|`);
    for (const s of steps) {
      const name = s.kind === 'scene' ? `scene ${s.id}` : `${s.id}${s.star ? ' ★' : ''}`;
      console.log(`| ${name} | ${f(s.newPlaced)} | ${f(s.newTypes)} | ${f(s.newTerms)} | ${f(s.newControls)} |`);
    }
  }
}
