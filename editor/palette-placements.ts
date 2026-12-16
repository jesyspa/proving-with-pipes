// Compare the starting board with the reference to find what the palette teaches.
import { boardActionHighlights } from '../campaign/lints.mjs';
import type { Problem } from '../campaign/lints.mjs';
import type { Level } from '../campaign/schema.mjs';
import { paletteItems } from './app/interact/palette.ts';
import { levelPlacements } from './level-placements.ts';
import type { Shift } from './level.ts';

export function* palettePlacements(shift: Shift, marked: Set<string>) {
  for (const [i, level] of shift.chapter.levels.entries()) {
    // A badge teaches the placement tool, regardless of its input family.
    const placed = new Set([...levelPlacements(shift, i)].map(key => key.split(':')[0]));
    const first = new Set<string>();
    const items = level.hideBlocks ? [] : paletteItems({ shift, i, job: level }).flatMap(s => s.items);
    for (const { key, template } of items) {
      // Match variants have distinct keys but teach the same placement.
      const constant = template.kind === 'const' && key.startsWith('const:');
      const part = constant ? template.name : key === 'number' ? 'number' : template.kind;
      const control = constant ? key.slice('const:'.length) : part === 'build' ? 'built' : part;
      if (!placed.has(part) || marked.has(control)) continue;
      first.add(control);
      marked.add(control);
    }
    yield { level, placed, first };
  }
}

export function paletteHighlightProblems(level: Level, first: ReadonlySet<string>): Problem[] {
  const expected = new Set(first);
  const at = { job: level.id, field: 'highlights' };
  const problems: Problem[] = [];
  for (const control of level.highlights ?? []) {
    if (!boardActionHighlights.has(control) && !expected.delete(control)) {
      problems.push({ ...at, code: 'not-new-placement', message: `${control} is not a first required palette placement` });
    }
  }
  for (const control of expected) {
    problems.push({ ...at, code: 'missing-new-placement', message: `${control} is a first required palette placement` });
  }
  return problems;
}
