// A job's new block badge stays until the block is chosen or used.
import { numeral } from '../../../core/notation.ts';
import type { Machine } from '../../graph.ts';
import type { Ctx } from '../view.ts';

// How often the board uses each control, by its name in `highlights`.
// A map or bind zone counts by its implementation block.
export function controlUses(machine: Machine, families: { map?: string[]; bind?: string[] } = {}) {
  const uses = new Map<string, number>();
  const add = (control: string, n = 1) => uses.set(control, (uses.get(control) ?? 0) + n);
  for (const n of machine.nodes) {
    if (n.locked) continue;
    if (n.kind === 'const') {
      const zone = families.map?.includes(n.name) ? 'map' : families.bind?.includes(n.name) ? 'bind' : null;
      add(zone ?? (numeral(n.name) ? 'number' : n.name));
    } else add(n.kind === 'build' ? 'built' : n.kind);
    if (n.kind === 'lambda') add('input', n.ports.length - 1);
    if ('blueprint' in n && n.blueprint) add('blueprint');
  }
  return uses;
}

// The highlighted controls the player has yet to use.
export function pendingHighlights(highlights: readonly string[] | undefined, uses: Map<string, number>, before: Map<string, number>) {
  return (highlights ?? []).filter((c) => (uses.get(c) ?? 0) <= (before.get(c) ?? 0));
}

// The page controls that stand for a highlighted name.
export function controlSelector(name: string) {
  const palette = name === 'number' ? 'number' : ['match', 'self', 'lambda', 'pi'].includes(name) ? name : null;
  return name === 'blueprint' || name === 'input' ? undefined
    : name === 'built' ? '#palette [data-palette="build"]'
    : name === 'map' || name === 'bind' ? `#palette [data-palette="${name}"], #palette [data-palette^="${name}:"]`
    : `#palette [data-palette="${palette ?? `const:${name}`}"]`;
}

export function setupFirstUse(ctx: Ctx) {
  const { game } = ctx;
  let job = '', before = new Map<string, number>(), pending: string[] = [];
  const families = () => {
    const zones = game.shift.zones[game.i];
    return { map: zones.map?.map((z) => z.name), bind: zones.bind?.map((z) => z.name) };
  };
  return {
    refresh() {
      if (job !== game.jobKey()) {
        job = game.jobKey();
        before = controlUses(game.start(), families());
      }
      const uses = controlUses(game.machine, families());
      pending = game.solved ? [] : pendingHighlights(game.job.highlights, uses, before);
    },
    draw() {
      const lit = new Set(pending.flatMap(c => {
        const selector = controlSelector(c);
        return selector ? [...document.querySelectorAll(selector)] : [];
      }));
      for (const el of document.querySelectorAll('#palette [data-palette]')) {
        el.classList.toggle('new-block', lit.has(el) && !el.classList.contains('active'));
      }
    },
  };
}
