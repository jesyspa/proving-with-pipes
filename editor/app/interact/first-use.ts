// First-use highlights: the controls a job lists in `highlights` pulse until
// the player has used each one more often than the job's starting board does.
import { numeral } from '../../../core/notation.ts';
import type { Machine } from '../../graph.ts';
import type { Ctx } from '../view.ts';
import type { ChapterOutline } from '../../../campaign/schema.mjs';
import type { ControlFeature } from '../../../campaign/control-features.mjs';

// Whether this is the first campaign level offering a panel, not merely a
// topic's first. The opening level never counts: everything there is new.
export function firstPanelLevel(outline: readonly ChapterOutline[], c: number, i: number, panel: ControlFeature) {
  const first = outline.findIndex(topic => topic.controls?.[panel] !== undefined);
  return c === first && outline[c]?.controls?.[panel] === i && (c > 0 || i > 0);
}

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
    // A λ zone is placed as a blueprint wherever the job has Blueprint.
    if (n.kind !== 'lambda' && 'blueprint' in n && n.blueprint) add('blueprint');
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
  // An action on a block or output stands in the Selected box and the hover bar.
  const actions = (box: string, action: string) => `#${box}, #hover-actions [data-action="${action}"]`;
  return name === 'blueprint' ? actions('blueprint', 'blueprint')
    : name === 'built' ? `#palette [data-palette="build"], ${actions('build', 'apply')}` : name === 'input' ? '#board [data-addport]'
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
    get inputPending() { return pending.includes('input'); },
    refresh() {
      if (job !== game.jobKey()) {
        job = game.jobKey();
        before = controlUses(game.start(), families());
      }
      const uses = controlUses(game.machine, families());
      pending = game.solved ? [] : pendingHighlights(game.job.highlights, uses, before);
    },
    draw() {
      const lit = new Set(pending.flatMap((c) => [...document.querySelectorAll(controlSelector(c))].filter(el => !el.closest('[hidden]:not(#hover-actions)'))));
      for (const el of document.querySelectorAll('.first-use')) if (!lit.has(el)) el.classList.remove('first-use');
      // The block being placed is already chosen.
      for (const el of lit) el.classList.toggle('first-use', !el.classList.contains('active'));
      // The hotkey bar arrives with the Blocks panel, so the two pulse together.
      const palette = document.querySelector('#palette');
      const introduced = firstPanelLevel(game.outline, game.c, game.i, 'blocks')
        && [...lit].some(el => palette?.contains(el) && !el.classList.contains('active'));
      for (const panel of [palette, document.querySelector('#hotbar')]) panel?.classList.toggle('first-panel', introduced);
    },
  };
}
