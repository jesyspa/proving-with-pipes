// Compare the starting board with the reference to find what the palette teaches.
import { boardActionHighlights } from '../campaign/lints.mjs';
import type { Problem } from '../campaign/lints.mjs';
import type { Level } from '../campaign/schema.mjs';
import { numeral } from '../core/notation.ts';
import { paletteItems } from './app/interact/palette.ts';
import { blockBlueprintReference, starterParts } from './job-hint.ts';
import { startMachine } from './level.ts';
import type { Shift } from './level.ts';

export function* palettePlacements(shift: Shift, marked: Set<string>) {
  for (const [i, level] of shift.chapter.levels.entries()) {
    const start = startMachine(shift, i);
    let ref = shift.machine(i, { solution: true, locked: true });
    if (level.allows.blueprint && !level.allows.lambda) ref = blockBlueprintReference(ref, start);
    const supplied = starterParts(start, ref);
    if (!supplied) throw new Error(`${shift.chapter.id}/${level.id}: starter parts must fit the reference solution`);
    const missing = new Map(ref.nodes.filter(n => !n.locked && n.kind !== 'arm' && !supplied.has(n.id))
      .map(n => [n.id, n.kind === 'const' ? numeral(n.name) ? 'number' : n.name : n.kind]));
    // Map and Bind place both the implementation and callback zone. The
    // callback's body still needs its own blocks.
    const nodes = new Map(ref.nodes.map(n => [n.id, n]));
    const incoming = Map.groupBy(ref.wires, w => w.to.node);
    for (const kind of ['map', 'bind'] as const) for (const impl of shift.zones[i][kind] ?? []) {
      for (const [id, name] of missing) {
        const node = nodes.get(id);
        if (node?.kind !== 'const' || name !== impl.name) continue;
        const fn = incoming.get(id)?.find(w => w.to.port.kind === 'arg' && w.to.port.index === (impl.first ? 3 : 2));
        const callback = fn?.from.port.kind === 'out' && nodes.get(fn.from.node);
        if (!callback || callback.kind !== 'lambda' || callback.zone !== node.zone ||
            callback.ports.length !== 1 || callback.blueprint?.abstract.length !== 1) continue;
        missing.set(id, kind);
        missing.delete(callback.id);
      }
    }
    const placed = new Set(missing.values());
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
