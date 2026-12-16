// The placement part of the curriculum: what the reference needs beyond the
// starting board. Both the curriculum report and the editor read these needs.
import { numeral } from '../core/notation.ts';
import { spine } from '../core/terms.ts';
import type { Machine, Node } from './graph.ts';
import { samePort } from './graph.ts';
import { blockBlueprintReference, starterParts } from './job-hint.ts';
import { startMachine } from './level.ts';
import type { Shift } from './level.ts';

export function matchFamily(shift: Shift, i: number, ref: Machine, match: Extract<Node, { kind: 'match' }>): string {
  const arm = ref.nodes.find(n => n.kind === 'arm' && n.match === match.id);
  if (arm?.kind === 'arm') {
    const ctor = shift.core.declaration(arm.ctor);
    if (ctor.kind === 'constructor') return ctor.family.name;
  }
  // An empty Match has no constructor to identify it.
  const pipe = ref.wires.find(w => w.to.node === match.id && w.to.port.kind === 'scrutinee')!;
  const { analysis } = shift.check(i, ref).machines.at(-1)!;
  const input = analysis.outlets.get(pipe.from.node)?.find(o => samePort(o.outlet, pipe.from.port));
  const head = input?.type && spine(analysis.metas.whnf(input.type))[0];
  if (head?.tag !== 'const') throw new Error(`${shift.chapter.id}/${shift.level(i).id}: unknown Match family`);
  return head.name;
}

const cache = new WeakMap<Shift, Map<number, ReadonlySet<string>>>();
export function levelPlacements(shift: Shift, i: number): ReadonlySet<string> {
  let levels = cache.get(shift);
  if (!levels) cache.set(shift, levels = new Map());
  const cached = levels.get(i);
  if (cached) return cached;
  const level = shift.level(i);
  const start = startMachine(shift, i);
  let ref = shift.machine(i, { solution: true, locked: true });
  if (level.allows.blueprint && !level.allows.lambda) ref = blockBlueprintReference(ref, start);
  const supplied = starterParts(start, ref);
  if (!supplied) throw new Error(`${shift.chapter.id}/${level.id}: starter parts must fit the reference solution`);
  const missing = new Map(ref.nodes.filter(n => !n.locked && n.kind !== 'arm' && !supplied.has(n.id))
    .map(n => [n.id, n.kind === 'const' ? numeral(n.name) && !level.allows.constants.includes(n.name) ? 'number' : n.name
      : n.kind === 'match' ? `match:${matchFamily(shift, i, ref, n)}` : n.kind]));
  // A container zone places the implementation and its callback together.
  const zones = shift.zones[i];
  if (zones.map?.length || zones.bind?.length) {
    const nodes = new Map(ref.nodes.map(n => [n.id, n]));
    const incoming = Map.groupBy(ref.wires, w => w.to.node);
    for (const kind of ['map', 'bind'] as const) for (const impl of zones[kind] ?? []) {
      for (const [id, name] of missing) {
        const node = nodes.get(id);
        if (node?.kind !== 'const' || name !== impl.name) continue;
        const fn = incoming.get(id)?.find(w => w.to.port.kind === 'arg' && w.to.port.index === (impl.first ? 3 : 2));
        const callback = fn?.from.port.kind === 'out' && nodes.get(fn.from.node);
        if (!callback || callback.kind !== 'lambda' || callback.zone !== node.zone ||
            callback.ports.length !== 1 || callback.blueprint?.abstract.length !== 1) continue;
        missing.set(id, `${kind}:${impl.family}`);
        missing.delete(callback.id);
      }
    }
  }
  const needed = new Set(missing.values());
  levels.set(i, needed);
  return needed;
}
