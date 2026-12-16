// Compare the starting board with the reference to find what the palette teaches.
import type { Chapter } from '../campaign/schema.mjs';
import { paletteItems } from './app/interact/palette.ts';
import { levelPlacements } from './level-placements.ts';
import { Shift } from './level.ts';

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

// A palette block is marked new in the first level, in campaign order, that
// asks the player to place it. The outline carries the marks, so a level can
// show them without building every earlier level.
export function paletteMarks(chapters: readonly Chapter[]): string[][][] {
  const marked = new Set<string>();
  return chapters.map(chapter => [...palettePlacements(new Shift(chapter), marked)].map(({ first }) => [...first]));
}
