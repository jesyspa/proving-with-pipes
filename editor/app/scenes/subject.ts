import type { Subject } from '../../../campaign/schema.mjs';
import { portKey, rootOf, socketScope, zonesBetween } from '../../graph.ts';
import type { Machine, Node } from '../../graph.ts';
import type { Pt, Rect } from '../board.ts';
import { passesThrough, tagOutline } from '../canvas/geometry.ts';
import { esc } from '../canvas/render.ts';
import { drawSceneText, layoutSceneText } from './scene-text.ts';
import { wallsOf } from '../canvas/scene.ts';
import type { Scene, Side } from '../canvas/scene.ts';
import type { Palette } from '../canvas/theme.ts';

const result = portKey({ kind: 'result' });

interface Contact { at: Pt; source: string; level: boolean }
interface Target { kind: 'node' | 'outlet' | 'socket' | 'wire'; id: string; box?: Rect; constant?: string; sides?: readonly Side[]; outline?: Pt[]; contact?: Contact }

const namedZone = (node: Node, name: string) => (node.kind === 'lambda' || node.kind === 'pi') && node.ports.some(p => p.name === name);

export function resolveSubject({ at, callout }: Subject, machine: Machine, scene: Scene, frame: Rect, blockName: (name: string) => string) {
  const entry = /^(.+)@zone:(.+)$/.exec(at);
  if (entry) return resolveEntry(at, entry[1], entry[2], machine, scene, frame);
  const root = scene.nodes[0];
  const candidates: Target[] = [];
  const shown = new Map(scene.nodes.map(part => [part.id, part]));
  const addPort = (node: string, key: string, kind: 'outlet' | 'socket') => {
    const part = shown.get(node);
    const plug = part?.plugs.find(q => q.key === key && (kind === 'outlet' ? q.outlet : q.socket));
    const box = plug?.pill;
    const outline = box && plug && (plug.side === 'top' || plug.side === 'bottom')
      ? tagOutline(box, plug.side, plug.unit ?? 1, !!plug.boxed, passesThrough(part!) && !!plug.tag) : undefined;
    candidates.push({ kind, id: `${node}|${key}`, box, outline });
  };
  if (at === 'output') addPort(root.id, result, 'socket');
  const canonical = blockName(at);
  for (const n of machine.nodes) {
    const part = shown.get(n.id);
    if (at.startsWith('zone:')) {
      if (namedZone(n, at.slice('zone:'.length)))
        candidates.push({ kind: 'node', id: n.id, box: part?.sheet ?? part, sides: part?.steps ? ['left', 'bottom'] : undefined });
      continue;
    }
    if (n.kind === 'self' && at === 'Self') candidates.push({ kind: 'node', id: n.id, box: part });
    if (n.kind === 'const' && (n.name === at || n.name === canonical))
      candidates.push({ kind: 'node', id: n.id, box: part, constant: n.name });
    if ('ports' in n) for (const port of n.ports) if (port.name === at) addPort(n.id, portKey({ kind: 'port', port: port.id }), 'outlet');
  }
  const repeatedConstant = candidates[0]?.constant;
  const repeats = callout === undefined && repeatedConstant !== undefined && candidates.every(c => c.constant === repeatedConstant);
  if (candidates.length > 1 && !repeats) throw new Error(`subject.at ${at}: ${candidates.length} targets`);
  const targets = candidates.filter(t => t.box && overlaps(t.box, frame));
  if (!targets.length) throw new Error(`subject.at ${at}: no visible target`);
  const lit = new Set(targets.map(t => `${t.kind}:${t.id}`));
  for (const { wire } of scene.wires) if (lit.has(`outlet:${wire.from.node}|${portKey(wire.from.port)}`)) lit.add(`wire:${wire.id}`);
  return { targets, picked: (kind: string, id: string) => lit.has(`${kind}:${id}`) };
}

function resolveEntry(at: string, inputName: string, zoneName: string, machine: Machine, scene: Scene, frame: Rect) {
  const root = rootOf(machine)!;
  const inputs = root.ports.filter(p => p.name === inputName);
  const zones = machine.nodes.filter(n => namedZone(n, zoneName));
  if (inputs.length > 1 || zones.length > 1) throw new Error(`subject.at ${at}: ambiguous input or zone`);
  const zone = scene.nodes.find(p => p.id === zones[0]?.id);
  const input = inputs[0];
  if (!input || !zone) throw new Error(`subject.at ${at}: no visible target`);
  const nodes = new Map(machine.nodes.map(n => [n.id, n]));
  const walls = wallsOf(zone);
  const source = `${root.id}|${portKey({ kind: 'port', port: input.id })}`;
  const lit = new Set<string>();
  const entries: { id: string; contact: Contact; distance: number }[] = [];
  for (const { wire, path } of scene.wires) {
    if (wire.from.node !== root.id || wire.from.port.kind !== 'port' || wire.from.port.port !== input.id) continue;
    if (!zonesBetween(nodes, socketScope(nodes.get(wire.to.node)!, wire.to.port), root.id)?.includes(zone.id)) continue;
    let distance = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], level = a.y === b.y;
      const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      let first: { at: Pt; travel: number } | undefined;
      for (const wall of walls) {
        const tip = level && !wall.w && a.y > wall.y && a.y < wall.y + wall.h ? { x: wall.x, y: a.y }
          : !level && !wall.h && a.x > wall.x && a.x < wall.x + wall.w ? { x: a.x, y: wall.y } : undefined;
        if (!tip || !overlaps(bounds(a, b), bounds(tip, tip))) continue;
        const travel = Math.abs(a.x - tip.x) + Math.abs(a.y - tip.y);
        if (travel > 0 && travel < length && (!first || travel < first.travel)) first = { at: tip, travel };
      }
      // The pipe starts outside the zone, so its first crossing is an entry.
      if (first) {
        if (overlaps(bounds(first.at, first.at), frame)) {
          lit.add(wire.id);
          entries.push({ id: wire.id, contact: { at: first.at, source, level }, distance: distance + first.travel });
        }
        break;
      }
      distance += length;
    }
  }
  if (!entries.length) throw new Error(`subject.at ${at}: no visible target`);
  const targets = entries.sort((a, b) => a.distance - b.distance).map(({ contact, id }): Target => ({
    kind: 'wire', id, contact, box: bounds(contact.at, contact.at), sides: contact.level ? ['top', 'bottom'] : ['left', 'right'],
  }));
  return { targets, picked: (kind: string, id: string) => kind === 'wire' && lit.has(id) };
}

const CLEAR = 3, HEAD = 7, HALF = 4;
const sides: readonly Side[] = ['top', 'bottom', 'left', 'right'];
const n = (v: number) => +v.toFixed(1);
const d = (points: Pt[]) => 'M' + points.map(p => `${n(p.x)} ${n(p.y)}`).join('L');
const overlaps = (a: Rect, b: Rect, gap = 0) => a.x <= b.x + b.w + gap && a.x + a.w >= b.x - gap
  && a.y <= b.y + b.h + gap && a.y + a.h >= b.y - gap;
const bounds = (a: Pt, b: Pt): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

// Search outward from each usable edge. Every segment is orthogonal, so its
// bounding rectangle (with clearance) also tests the entire segment.
export function placeCallout(text: string, target: Target, obstacles: Rect[], frame: Rect, contactRuns: Rect[] = [], boardEdge: Rect[] = []) {
  const hit = target.box!;
  const blocked = obstacles.filter(box => box !== hit);
  // Only the arrow's last leg may cross `boardEdge`.
  const clear = [hit, ...blocked, ...contactRuns, ...boardEdge];
  const outlineOf = () => target.outline ?? [{ x: hit.x, y: hit.y }, { x: hit.x + hit.w, y: hit.y },
    { x: hit.x + hit.w, y: hit.y + hit.h }, { x: hit.x, y: hit.y + hit.h }];
  // A card is tried at full width first; a narrower wrap is used only when no card fits at full width.
  for (const columns of [23, 12, 8]) {
    const layout = layoutSceneText(text, columns, 10), { w, h } = layout;
    const found = cornerPlacement(layout, w, h) ?? sidePlacement(layout, w, h);
    if (found) return { ...found, layout };
  }
  return undefined;

  // The arrow leaves the target, bends once, and runs to the card's corner-to-edge line, as before.
  function cornerPlacement(layout: ReturnType<typeof layoutSceneText>, w: number, h: number) {
    let best: { box: Rect; path: Pt[]; head: Pt[]; score: number } | undefined;
    for (const side of target.sides ?? sides) {
      const horizontal = side === 'top' || side === 'bottom';
      const dir = side === 'top' || side === 'left' ? -1 : 1;
      const tangent = (p: Pt) => horizontal ? p.x : p.y, normal = (p: Pt) => horizontal ? p.y : p.x;
      const outline = outlineOf();
      const across = outline.map(tangent), lo = Math.min(...across), span = Math.max(...across) - lo;
      const normalSize = horizontal ? h : w, tangentSize = horizontal ? w : h;
      const pt = (u: number, v: number): Pt => horizontal ? { x: u, y: v } : { x: v, y: u };
      for (const fraction of target.contact ? [.5] : [.5, .3, .7, .15, .85]) {
        const u = lo + span * fraction;
        // Intersect the tag's outline, including its slant, from this direction.
        const edges = outline.flatMap((a, i) => {
          const b = outline[(i + 1) % outline.length], l = tangent(a), r = tangent(b);
          return l !== r && u >= Math.min(l, r) && u <= Math.max(l, r)
            ? [normal(a) + (normal(b) - normal(a)) * (u - l) / (r - l)] : [];
        });
        const edge = target.contact ? normal(target.contact.at) : dir < 0 ? Math.min(...edges) : Math.max(...edges);
        const tip = pt(u, edge);
        if (!overlaps(bounds(tip, tip), frame)) continue;
        const base = edge + dir * HEAD;
        const head = [tip, pt(u - HALF, base), pt(u + HALF, base)];
        if (blocked.some(b => overlaps(bounds(pt(u - HALF, edge), pt(u + HALF, base)), b, 1))) continue;
        for (const rise of [16, 24, 36, 52, 72, 100, 140]) {
          const v = edge + dir * rise, elbow = pt(u, v);
          if (blocked.some(b => overlaps(bounds(elbow, tip), b, 1))) break;
          // Only the arrowhead may touch the target pipe; the shaft must stay clear.
          if (contactRuns.some(b => overlaps(bounds(elbow, pt(u, base)), b, 1))) break;
          for (const run of [0, -12, 12, -24, 24, -40, 40, -64, 64, -96, 96]) {
            const score = rise + Math.abs(run) + (run ? 8 : 0) + Math.abs(fraction - .5) * 8;
            if (best && score >= best.score) continue;
            const tail = pt(u + run, v);
            const across = u + (run ? run + Math.sign(run) * tangentSize / 2 : 0);
            const away = v + (run ? 0 : dir * normalSize / 2);
            const center = pt(across, away), box = { x: center.x - w / 2, y: center.y - h / 2, w, h };
            if (clear.some(b => overlaps(box, b, CLEAR))) continue;
            if (run && clear.some(b => overlaps(bounds(tail, elbow), b, 1))) continue;
            best = { box, path: run ? [tail, elbow, tip] : [tail, tip], head, score };
          }
        }
      }
    }
    return best && { ...best, layout };
  }

  // The arrow leaves the target straight, bends once, and meets the card's near side at a point away from its
  // corners. Used only when the corner placement above has no room, so existing placements do not change.
  function sidePlacement(layout: ReturnType<typeof layoutSceneText>, w: number, h: number) {
    let best: { box: Rect; path: Pt[]; head: Pt[]; score: number } | undefined;
    for (const side of target.sides ?? sides) {
      if (target.contact) continue;
      const horizontal = side === 'top' || side === 'bottom';
      const dir = side === 'top' || side === 'left' ? -1 : 1;
      const tangent = (p: Pt) => horizontal ? p.x : p.y, normal = (p: Pt) => horizontal ? p.y : p.x;
      const outline = outlineOf();
      const across = outline.map(tangent), lo = Math.min(...across), span = Math.max(...across) - lo;
      const normalSize = horizontal ? h : w, tangentSize = horizontal ? w : h;
      const pt = (u: number, v: number): Pt => horizontal ? { x: u, y: v } : { x: v, y: u };
      for (const fraction of [.5, .3, .7, .15, .85]) {
        const u = lo + span * fraction;
        const edges = outline.flatMap((a, i) => {
          const b = outline[(i + 1) % outline.length], l = tangent(a), r = tangent(b);
          return l !== r && u >= Math.min(l, r) && u <= Math.max(l, r)
            ? [normal(a) + (normal(b) - normal(a)) * (u - l) / (r - l)] : [];
        });
        const edge = dir < 0 ? Math.min(...edges) : Math.max(...edges);
        const tip = pt(u, edge);
        if (!overlaps(bounds(tip, tip), frame)) continue;
        const base = edge + dir * HEAD;
        const head = [tip, pt(u - HALF, base), pt(u + HALF, base)];
        if (blocked.some(b => overlaps(bounds(pt(u - HALF, edge), pt(u + HALF, base)), b, 1))) continue;
        for (const rise of [16, 24, 36, 52, 72, 100, 140]) {
          const v = edge + dir * rise, elbow = pt(u, v);
          if (blocked.some(b => overlaps(bounds(elbow, tip), b, 1))) break;
          for (const s of [16, 24, 36, 52, 72, 96, 120]) for (const sign of [1, -1]) {
            const len = rise + s;
            if (len > 160) continue;
            const t = u + sign * s, tail = pt(t, v);
            // The card's near edge is at `t`; the arrow reaches it at `v` inside the card's normal extent.
            for (const cf of [.5, .25, .75, .12, .88]) {
              const n0 = v - cf * normalSize;
              const tLo = sign > 0 ? t : t - tangentSize;
              const box = horizontal ? { x: tLo, y: n0, w, h } : { x: n0, y: tLo, w, h };
              const score = len + Math.abs(cf - .5) * 8;
              if (best && score >= best.score) continue;
              if (clear.some(b => overlaps(box, b, CLEAR))) continue;
              if (clear.some(b => overlaps(bounds(elbow, tail), b, 1))) continue;
              best = { box, path: [tail, elbow, tip], head, score };
            }
          }
        }
      }
    }
    return best && { ...best, layout };
  }
}

export function drawCallout(at: string, { box, path, head, layout }: NonNullable<ReturnType<typeof placeCallout>>, P: Palette) {
  const { x, y, w, h } = box;
  const label = drawSceneText(layout, x + w / 2, y, P);
  return `<g class="scene-callout" data-points="${esc(at)}"><path d="${d(path)}" fill="none" stroke="${P.accent}" stroke-width="1.5"/><path d="${d(head)}Z" fill="${P.accent}"/>` +
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="8" fill="${P.pillFill}" stroke="${P.accent}" stroke-width="1.5"/>${label}</g>`;
}
