// @ts-check
// What the tests ask of a shift beyond parsing and type-checking: writing rules
// and palettes. The campaign editor refuses to save a shift that breaks one.
import { implicitInfo } from '../core/lean.ts';
import { boardWords } from '../core/notation.ts';
import { leanCore } from '../core/prelude.ts';
import { behaviorGoal, proofGoal, proofReading } from './behavior-goals.mjs';
import { declareTypes } from './elaborate.mjs';
import { hiddenMentions } from './names.mjs';
import { needsClosure } from './needs.mjs';
import { allBeats } from './schema.mjs';
import { floorOf, parseSolution, parseStatement, requirements } from './solution.mjs';
import { inlineRuns } from './text.mjs';

/** @typedef {import('./schema.mjs').Chapter} Chapter */
/** @typedef {import('./schema.mjs').Level} Level */
/** @typedef {{ job?: string, scene?: string, beat?: number, field: string, message: string, code?: string, term?: string }} Problem */

const features = /** @type {const} */ (['match', 'self', 'blueprint', 'build', 'lambda']);
const optional = /** @type {const} */ (['numerals', 'map', 'bind', 'pi']);

// Names from Lean and logic books belong in a job's leanNote unless a
// teaching beat or debrief defines the topic's own vocabulary for the player.
const leanVocabulary = new RegExp(String.raw`=>|\b(?:Lean|fun|logic|mathematicians|modus (?:ponens|tollens)|De Morgan|excluded middle|contrapositive|proof by cases|case analysis|induction|inductive|axiom|definitionally|dependent pattern|structural recursion|recursion|recursive|transitive|associativity|identity (?:function|law)|currying|functors?|monads?|predicates?|witness)\b`, 'gi');
const taughtVocabulary = new Map([
  ['InductiveTypes/two_rules/stack/text', 'inductive'],
  ['InductiveTypes/swap_stack/outro', 'recursive'],
  ['NaturalNumbersAndRecursion/double/outro', 'recursion'],
  ['FunctorsAndMonads/option_map/outro', 'functors'],
  ['FunctorsAndMonads/closing/b4/text', 'monads'],
]);

// Words the main campaign's text avoids, with the word the game uses instead. A
// block's exact name may hold one, as in `flag as number`.
const banned = /** @type {const} */ ([
  [/\bitems?\b/i, 'value or connection'], [/\bshifts?\b/i, 'topic'], [/\bjobs?\b/i, 'level'], [/\bmachines?\b/i, 'block or board'],
  // Apply names the operation: the block applies a function to arguments.
  [/\bBuilds?\b/, 'Apply'], [/\bbuilds?\b/, 'your board'], [/\bflags?\b/i, 'Bool'], [/\bchoices?\b/i, 'a value of a sum type'], [/\breasons?\b/i, 'proof'],
  [/\bclaims?\b/i, 'proposition'], [/\bcompartments?\b/i, 'field'], [/\bpack(?:s|ed|ing)?\b/i, 'make or put together'], [/\btags?\b/i, 'label'],
  [/\bsockets?\b/i, 'port or input'], [/\b(?:un|re)?wir(?:e|es|ed|ing)\b/i, 'pipe'], [/\boutlets?\b/i, 'output'], [/\barms?\b/i, 'case'], [/\bstatements?\b/i, 'target'], [/\bsorts?\b/i, 'Type or Prop'],
  [/Π zone/i, 'a plain description'], [/use in place/i, 'Turn back into a zone'], [/function zones?/i, 'blueprint'],
]);

// Blocks show a word for these, so player text uses the word too. A job's name
// can be an English word, so only a code span of the name alone refers to its
// block. A longer code span quotes an expression as wires write it.
const isJobName = (/** @type {string} */ name) => !name.includes('.') && name !== 'congrArg';
// A block that shows its Lean name can be referred to by that name.
const names = [...boardWords.keys()].filter((name) => boardWords.get(name) !== name);
const leanConstant = new RegExp(String.raw`(?<![\w.'])(?:${names.filter((n) => !isJobName(n)).join('|').replaceAll('.', '\\.')})(?![\w']|\.\w)|(?<=\x60)(?:${names.filter(isJobName).join('|')})(?=\x60)`);

const boardNames = new Set([...boardWords.values(), '+', 'Not', 'Apply', 'Match', 'Self', 'Number', 'Π']);
const fence = /^```lean[ \t]*\n[\s\S]*?\n```[ \t]*$/gm;
/** @param {string} text */
const proseRuns = (text) => inlineRuns(text.replace(fence, '\n\n'), { level: 'layer', levels: 'layers', name: n => `layer ${n}` });
/** Text without exact block names or button references. @param {string | undefined} text */
const unquoted = (text) => proseRuns(text ?? '').map(run =>
  run.kind === 'control' || (run.kind === 'code' && boardNames.has(run.text)) ? '…' : run.text).join('');

// Capitalized names and multiword button labels can be checked without guessing
// whether a word like “paint” names the block or describes what it does.
const bareName = /\b(?:Match(?:es)?|Self|Bool(?:s)?|Nat)\b|\bApply(?=\s+blocks?\b|[’']s\b)|(?<=\b(?:an|the|each|one) )Apply\b/;
const bareControl = /\b(?:Make blueprint|Use function|Turn back into a (?:block|zone)|Show hint|Hide hint|Apply step)\b/;
/** @param {string} text */
function* referenceIssues(text) {
  const runs = proseRuns(text);
  for (const [i, run] of runs.entries()) {
    if (run.kind === 'control') {
      const before = runs[i - 1], after = runs[i + 1];
      if (!(before?.kind === 'text' && /\bpress\s+$/i.test(before.text)) &&
          !(after?.kind === 'text' && /^\s+buttons?\b/.test(after.text))) {
        // Two adjacent button references can share the trailing “buttons”.
        if (!(after?.kind === 'text' && /^\s+and\s+$/.test(after.text) && runs[i + 2]?.kind === 'control' && /^\s+buttons\b/.test(runs[i + 3]?.text ?? ''))) {
          yield ['control-reference', run.text, 'write “press {control:label}” or “the {control:label} button”'];
        }
      } else if (after?.kind === 'text' && /^\s+actions?\b/.test(after.text)) {
        yield ['control-reference', run.text, 'name the button, not an action'];
      }
    } else if (run.kind === 'text') {
      const label = run.text.match(bareControl)?.[0];
      if (label) yield ['control-reference', label, 'mark exact button labels with {control:label}'];
      const name = [...run.text.matchAll(/[“"]([^”"\n]+)[”"]/g)].map(([, name]) => name.replace(/[,.]$/, '')).find(name => boardNames.has(name)) ?? run.text.match(bareName)?.[0];
      if (name) yield ['name-reference', name, 'put exact block, type and port names in backticks'];
    } else if (bareControl.test(run.text)) {
      yield ['control-reference', run.text, 'mark exact button labels with {control:label}'];
    }
  }
}

const verbs = 'add|advance|answer|apply|assume|attach|build|change|check|choose|click|combine|compare|connect|consider|count|create|cut|delete|divide|double|drag|drop|draw|enter|feed|fill|find|flip|fold|follow|give|halve|hide|hold|imagine|join|keep|leave|let|look|make|match|mirror|move|multiply|name|notice|open|paint|pair|pick|pipe|place|press|prove|put|read|regroup|remember|remove|rename|replace|reset|return|reverse|rotate|run|see|select|send|set|show|split|stack|start|step|stop|subtract|suppose|swap|take|tap|think|transform|try|turn|type|unfold|use|wire|write|zip';
const imperative = new RegExp(String.raw`^(?:(?:first|next|now|then|please),?\s+)*(?:(?:do not|don['’]t|never)\s+)?(?:${verbs})\b`, 'i');
/** @param {string} text @returns {string[]} */
function proseSentences(text) {
  // Code and quoted names can contain words or punctuation that aren't prose.
  return proseRuns(text).map(run => run.kind === 'text' ? run.text.replace(/“[^”\n]+”|"[^"\n]+"/g, '…') : '…').join('')
    .split(/(?<=[.!?])\s+|\n[ \t]*\n+/)
    .map((s) => s.trim().replace(/^\(\s*/, ''))
    .filter(Boolean);
}

const goalAction = new RegExp(String.raw`^(?:${verbs}|list|print|save)\b`, 'i');
/** @param {string} text */
export function isGoalTask(text) {
  const sentences = proseSentences(text);
  return sentences.length > 0 && sentences.every((s) => goalAction.test(s));
}

/** @param {Chapter} chapter @returns {Problem[]} */
export function orderProblems(chapter) {
  /** @type {Problem[]} */
  const found = [];
  /** @param {Omit<Problem, 'message' | 'code' | 'term'>} at @param {string | undefined} text */
  const check = (at, text) => {
    for (const sentence of proseSentences(text ?? '').filter((s) => imperative.test(s))) {
      found.push({ ...at, code: 'order', message: `opens with a command: “${sentence}”` });
    }
  };
  check({ field: 'intro' }, chapter.intro);
  for (const job of chapter.levels) {
    for (const field of /** @type {const} */ (['intro', 'outro', 'leanNote'])) check({ job: job.id, field }, job[field]);
    // A goal directs the player; a formula’s reading still states a proposition.
    if (job.kind === 'theorem') check({ job: job.id, field: 'goal reading' }, proofReading(chapter.id, job.id));
  }
  for (const scene of chapter.scenes ?? []) allBeats(scene).forEach(({ text, subject }, beat) => {
    check({ scene: scene.id, beat, field: 'text' }, text);
    check({ scene: scene.id, beat, field: 'callout' }, subject?.callout);
  });
  return found;
}

/** @param {string} text */
const squash = (text) => text.replace(/\s+/g, ' ').trim();
// Whole names only, so that the solution `h` is not found inside “the”.
/** @param {string} text @param {string} term */
const contains = (text, term) => squash(text).split(squash(term)).some((before, i, parts) =>
  i > 0 && !/[\w']$/.test(parts[i - 1]) && !/^[\w']/.test(before));

/** Writing rules for player text. `vocabulary` is off outside the main campaign; `names` is on for the main campaign's own shifts, which also avoid the words the game replaced with its own (see `banned`). @param {Chapter} chapter @returns {Problem[]} */
export function writingProblems(chapter, { vocabulary = true, names = false } = {}) {
  /** @type {Problem[]} */
  const found = [];
  /** @param {Omit<Problem, 'message' | 'code' | 'term'>} at @param {string | undefined} text */
  const avoided = (at, text) => {
    const shown = names ? unquoted(text) : undefined;
    for (const [word, instead] of banned) {
      const hit = shown?.match(word);
      if (hit) found.push({ ...at, code: 'banned-word', term: hit[0], message: `“${hit[0]}” is not a word for the player: say “${instead}”` });
    }
  };
  /** @param {Omit<Problem, 'message' | 'code' | 'term'>} at @param {string | undefined} text */
  const references = (at, text) => {
    if (!names || !text) return;
    for (const [code, term, message] of referenceIssues(text)) found.push({ ...at, code, term, message });
  };
  /** @param {Omit<Problem, 'message' | 'code' | 'term'>} at @param {string | undefined} text */
  const named = (at, text) => {
    references(at, text);
    const name = vocabulary && text?.replace(/`[^`]*\s[^`]*`/g, '…').match(leanConstant)?.[0];
    if (name) found.push({ ...at, code: 'board-word', term: name, message: `the board calls ${name} “${boardWords.get(name)}”` });
    avoided(at, text);
  };
  /** @param {Omit<Problem, 'message' | 'code' | 'term'>} at @param {string | undefined} text @param {string} [beatId] */
  const plain = (at, text, beatId) => {
    named(at, text);
    // Exact block names can use Lean vocabulary, as in `excluded middle`.
    const key = [chapter.id, at.job ?? at.scene, beatId, at.field].filter(Boolean).join('/');
    const taught = taughtVocabulary.get(key);
    const word = vocabulary && [...(unquoted(text) ?? '').matchAll(leanVocabulary)].find(([word]) => word.toLowerCase() !== taught);
    if (word) found.push({ ...at, code: 'lean-vocabulary', term: word[0], message: `“${word[0]}” belongs in the Lean note` });
  };
  named({ field: 'title' }, chapter.title);
  plain({ field: 'intro' }, chapter.intro);
  for (const job of chapter.levels) {
    named({ job: job.id, field: 'title' }, job.title);
    if (job.kind === 'theorem') plain({ job: job.id, field: 'goal reading' }, proofReading(chapter.id, job.id));
    for (const [field, most] of /** @type {const} */ ([['intro', 3], ['outro', 4]])) {
      const text = job[field];
      if (text === undefined) continue;
      const sentences = text.match(/[.!?](\s|$)/g)?.length ?? 0;
      if (sentences < 1 || sentences > most) found.push({ job: job.id, field, code: 'sentence-count', message: `has ${sentences} sentences, not 1 to ${most}` });
      plain({ job: job.id, field }, text);
    }
    if (names) {
      // Each goal sentence tells the player what to deliver, not what the finished board does.
      const goal = job.kind === 'theorem' ? proofGoal : behaviorGoal(chapter.id, job.id);
      references({ job: job.id, field: 'goal' }, goal);
      avoided({ job: job.id, field: 'goal' }, goal);
      if (!isGoalTask(goal)) {
        found.push({ job: job.id, field: 'goal', code: 'not-a-task', message: 'every goal sentence must start with an action verb' });
      }
      // Text names an input only where the board shows the name.
      for (const [field, text] of /** @type {const} */ ([['goal', goal], ['intro', job.intro?.match(/`[^`]*`/g)?.join(' ')], ['outro', job.outro?.match(/`[^`]*`/g)?.join(' ')]])) {
        for (const name of text ? hiddenMentions(job.statement, job.showNames, text) : []) {
          found.push({ job: job.id, field, code: 'hidden-name', term: name, message: `names the input ${name}, which the board does not show` });
        }
      }
    }
    // The note is readable before the job is solved.
    references({ job: job.id, field: 'leanNote' }, job.leanNote);
    avoided({ job: job.id, field: 'leanNote' }, job.leanNote);
    for (const label of job.exampleLabels ?? []) {
      references({ job: job.id, field: 'exampleLabels' }, label);
      avoided({ job: job.id, field: 'exampleLabels' }, label);
    }
    if (job.leanNote && contains(job.leanNote, job.solution)) found.push({ job: job.id, field: 'leanNote', code: 'contains-solution', message: 'contains the solution' });
  }
  for (const scene of chapter.scenes ?? []) {
    named({ scene: scene.id, field: 'title' }, scene.title);
    [...scene.beats, ...scene.short ?? []].forEach((beat, i) => {
      plain({ scene: scene.id, beat: i, field: 'text' }, beat.text, beat.id);
      if (beat.subject?.callout) plain({ scene: scene.id, beat: i, field: 'callout' }, beat.subject.callout);
    });
  }
  return names ? [...found, ...orderProblems(chapter)] : found;
}

// Whether a statement's type ends in a sort, like `Type → Type`.
/** @param {import('./solution.mjs').Ast} type @returns {boolean} */
function formsTypes(type) {
  if (type.tag === 'binop' && type.op === '→') return formsTypes(type.right);
  if (type.tag === 'forall') return formsTypes(type.body);
  return type.tag === 'ident' && (type.name === 'Type' || type.name === 'Prop');
}

/** @param {Level} job @returns {Problem[]} The allows block, and the connective boards a proof needs. */
export function paletteShapeProblems({ id, kind, statement, solution, allows }) {
  /** @type {Problem[]} */
  const found = [];
  // A theorem proves a proposition; a type former is a value, so it is a def.
  if (kind === 'theorem' && formsTypes(parseStatement(statement).type)) {
    found.push({ job: id, field: 'kind', message: 'a theorem cannot have a type former as its type: make it a def' });
  }
  const keys = Object.keys(allows);
  const missing = ['constants', ...features].filter((k) => !keys.includes(k));
  if (missing.length) found.push({ job: id, field: 'allows', message: `does not say whether ${missing.join(', ')} is allowed` });
  const proof = `${statement}\n${solution}`;
  const expected = [
    ...(/∧|\bAnd\b/.test(proof) ? ['And.intro', 'And.left', 'And.right'] : []),
    ...(/∨|\bOr\b|\bClassical\.em\b/.test(proof) ? ['Or.inl', 'Or.inr'] : []),
  ];
  const offered = allows.constants.filter((name) => /^(And|Or)\./.test(name)).sort();
  if (offered.join() !== expected.join()) {
    found.push({ job: id, field: 'allows.constants', message: `the And and Or blocks should be ${expected.join(', ') || 'absent'}` });
  }
  return found;
}

/**
 * Each solution uses only what its job allows.
 * @param {Chapter} chapter @param {import('./jobs.mjs').ChapterJobs['zones']} [zones] @returns {Problem[]}
 */
export function paletteUseProblems(chapter, zones) {
  const core = leanCore();
  declareTypes(core, chapter.types);
  // A constant's explicit arguments are its Π binders minus the implicit ones.
  const constantArity = (/** @type {string} */ name) => {
    let type;
    try { type = core.declaration(name).type; } catch { return undefined; }
    let count = 0;
    for (; type.tag === 'pi'; type = type.body) count++;
    return count - (implicitInfo(core, name)?.skip ?? 0);
  };
  /** @type {Map<string, number>} */
  const docks = new Map((chapter.library ?? []).map(({ id, statement, solution }) => [id, floorOf(statement, solution).docks.length]));
  return chapter.levels.flatMap((level, i) => {
    const floor = floorOf(level.statement, level.solution);
    const arity = (/** @type {string} */ name) => docks.get(name) ?? constantArity(name);
    const unknown = level.allows.constants.filter((name) => arity(name) === undefined)
      .map((name) => ({ job: level.id, field: 'allows.constants', message: `${name} is neither in the prelude nor an earlier job` }));
    const { needs, errors } = requirements(floor.body, floor.docks, {
      arity, self: { name: level.id, arity: floor.docks.length }, zones: chapter.zones && zones?.[i],
      supplied: typeof level.start === 'object' ? parseSolution(level.start.detached) : undefined,
    });
    docks.set(level.id, floor.docks.length);
    return [
      ...unknown,
      ...errors.map((message) => ({ job: level.id, field: 'solution', message })),
      ...[...needs.constants].filter((name) => !level.allows.constants.includes(name))
        .map((name) => ({ job: level.id, field: 'allows.constants', message: `the solution uses ${name}` })),
      ...[...features, ...optional].filter((feature) => needs[feature] && !level.allows[feature])
        .map((feature) => ({ job: level.id, field: `allows.${feature}`, message: 'the solution needs it' })),
    ];
  });
}

export const boardActionHighlights = new Set(['input', 'blueprint']);

/** Board action highlights are new to the shifts a job builds on, not to shifts beside it. @param {Chapter[]} chapters */
export function boardActionHighlightProblems(chapters) {
  /** @type {Map<string, Set<string>>} */
  const introduced = new Map();
  /** @type {(Problem & { chapter: string })[]} */
  const found = [];
  chapters.forEach((chapter, c) => {
    const known = new Set([...needsClosure(chapters, c)].flatMap((id) => [...introduced.get(id) ?? []]));
    const own = new Set();
    introduced.set(chapter.id, own);
    for (const level of chapter.levels) {
      for (const control of level.highlights ?? []) {
        if (!boardActionHighlights.has(control)) continue;
        if (known.has(control) || own.has(control)) {
          found.push({ chapter: chapter.id, job: level.id, field: 'highlights', message: `${control} was already introduced` });
        }
        own.add(control);
      }
    }
  });
  return found;
}
