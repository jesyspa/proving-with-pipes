import type { Subject } from '../../../campaign/schema.mjs';
import { portKey } from '../../graph.ts';
import type { Machine } from '../../graph.ts';
import type { Pt, Rect } from '../board.ts';
import { passesThrough, tagOutline, textW } from '../canvas/geometry.ts';
import { esc, SANS } from '../canvas/render.ts';
import type { Scene, Side } from '../canvas/scene.ts';
import type { Palette } from '../canvas/theme.ts';

const result = portKey({ kind: 'result' });

interface Target { kind: 'node' | 'outlet' | 'socket'; id: string; box?: Rect; constant?: string; sides?: readonly Side[]; outline?: Pt[] }

export function resolveSubject({ at, callout }: Subject, machine: Machine, scene: Scene, frame: Rect, blockName: (name: string) => string) {
  const root = scene.nodes[0];
  const candidates: Target[] = [];
  const shown = new Map(scene.nodes.map(part => [part.id, part]));
  const addPort = (node: string, key: string, kind: 'outlet' | 'socket') => {
    const part = shown.get(node);
    const plug = part?.plugs.find(q => q.key === key && (kind === 'outlet' ? q.outlet : q.socket));
    const box = plug?.pill;
    const outline = box && plug && (plug.side === 'top' || plug.side === 'bottom') && !plug.tag?.typeSocket
      ? tagOutline(box, plug.side, plug.unit ?? 1, !!plug.boxed, passesThrough(part!) && !!plug.tag) : undefined;
    candidates.push({ kind, id: `${node}|${key}`, box, outline });
  };
  if (at === 'output') addPort(root.id, result, 'socket');
  const canonical = blockName(at);
  for (const n of machine.nodes) {
    const part = shown.get(n.id);
    if (at.startsWith('zone:')) {
      if ((n.kind === 'lambda' || n.kind === 'pi') && n.ports.some(p => `zone:${p.name}` === at))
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
  return { target: targets[0], picked: (kind: string, id: string) => lit.has(`${kind}:${id}`) };
}

const SIZE = 15, LINE = 19, PAD = 10, CLEAR = 3, HEAD = 7, HALF = 4;
const sides: readonly Side[] = ['top', 'bottom', 'left', 'right'];
const n = (v: number) => +v.toFixed(1);
const d = (points: Pt[]) => 'M' + points.map(p => `${n(p.x)} ${n(p.y)}`).join('L');
const overlaps = (a: Rect, b: Rect, gap = 0) => a.x <= b.x + b.w + gap && a.x + a.w >= b.x - gap
  && a.y <= b.y + b.h + gap && a.y + a.h >= b.y - gap;
const bounds = (a: Pt, b: Pt): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

// Search outward from each usable edge. Every segment is orthogonal, so its
// bounding rectangle (with clearance) also tests the entire segment.
export function placeCallout(text: string, target: Target, obstacles: Rect[], frame: Rect) {
  const hit = target.box!;
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = lines.at(-1);
    if (last && [...last, ' ', ...word].length <= 23) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  const w = Math.max(...lines.map(line => textW(line, SIZE))) + 2 * PAD, h = lines.length * LINE + 2 * PAD;
  const blocked = obstacles.filter(box => box !== hit);
  const clear = [hit, ...blocked];
  let best: { box: Rect; path: Pt[]; head: Pt[]; score: number } | undefined;
  for (const side of target.sides ?? sides) {
    const horizontal = side === 'top' || side === 'bottom';
    const dir = side === 'top' || side === 'left' ? -1 : 1;
    const tangent = (p: Pt) => horizontal ? p.x : p.y, normal = (p: Pt) => horizontal ? p.y : p.x;
    const outline = target.outline ?? [{ x: hit.x, y: hit.y }, { x: hit.x + hit.w, y: hit.y },
      { x: hit.x + hit.w, y: hit.y + hit.h }, { x: hit.x, y: hit.y + hit.h }];
    const across = outline.map(tangent), lo = Math.min(...across), span = Math.max(...across) - lo;
    const normalSize = horizontal ? h : w, tangentSize = horizontal ? w : h;
    const pt = (u: number, v: number): Pt => horizontal ? { x: u, y: v } : { x: v, y: u };
    for (const fraction of [.5, .3, .7, .15, .85]) {
      const u = lo + span * fraction;
      // Intersect the tag's outline, including its slant, from this direction.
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
  return best && { ...best, lines };
}

export function drawCallout(at: string, { box, path, head, lines }: NonNullable<ReturnType<typeof placeCallout>>, P: Palette) {
  const { x, y, w, h } = box;
  const label = lines.map((line, i) => `<text x="${n(x + w / 2)}" y="${n(y + PAD + (i + .5) * LINE)}" text-anchor="middle" dominant-baseline="central" fill="${P.text}" font-family="${SANS}" font-size="${SIZE}" font-weight="700">${esc(line)}</text>`).join('');
  return `<g class="scene-callout" data-points="${esc(at)}"><path d="${d(path)}" fill="none" stroke="${P.accent}" stroke-width="1.5"/><path d="${d(head)}Z" fill="${P.accent}"/>` +
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="8" fill="${P.pillFill}" stroke="${P.accent}" stroke-width="1.5"/>${label}</g>`;
}
