import type { Presentation, Pt } from '../board.ts';
import type { Camera } from '../camera.ts';
import { inside, layerAt } from '../canvas/geometry.ts';
import { mergeWash } from '../canvas/landing.ts';
import type { LandingGesture } from '../canvas/landing.ts';
import { holderAt, local } from '../canvas/scene.ts';
import type { LandingValue, Part } from '../canvas/scene.ts';
import { samePort } from '../../graph.ts';
import type { End, Socket } from '../../graph.ts';
import { portLayer } from '../layers.ts';
import { shows } from '../canvas/visible.ts';
import type { Range } from '../canvas/visible.ts';
import type { Game, LandingPlan, Placement } from '../state.ts';
import type { View } from '../view.ts';
import { pastDragDistance } from './gesture.ts';

export const drawsZone = (tool: Placement | null) => !!tool && (
  tool.kind === 'lambda' || tool.kind === 'pi' || tool.kind === 'match' || tool.kind === 'map' || tool.kind === 'bind');

// A chosen socket takes precedence over an empty one under the pointer.
const SOCKET_REACH = 12; // on screen
function fedAt(game: Game, view: View, holder: Part, pointer: Pt): End<Socket> | undefined {
  const { placing } = view;
  if (view.feeding || !placing || placing.kind === 'build-from') return view.feeding ?? undefined;
  let nearest: End<Socket> | undefined, distance = SOCKET_REACH / view.camera.scale;
  for (const v of game.scene.nodes) for (const { socket, at, pill, wireable } of v.plugs) {
    const d = pill && inside(pill, pointer) ? 0 : Math.hypot(at.x - pointer.x, at.y - pointer.y);
    if (socket && wireable !== false && d <= distance && shows(game.scene.range, portLayer(game.layers, v.id, socket))) {
      nearest = { node: v.id, port: socket }; distance = d;
    }
  }
  if (nearest && !game.machine.wires.some(w => w.to.node === nearest.node && samePort(w.to.port, nearest.port))
    && game.placementFits(placing, holder.id, { feeds: nearest })) return nearest;
}

export function placementAt(game: Game, view: View, pointer: Pt) {
  const holder = holderAt(game.scene, pointer);
  if (!holder) return;
  const feeds = fedAt(game, view, holder, pointer);
  return { zone: holder.id, layer: feeds ? portLayer(game.layers, feeds.node, feeds.port)
    : holder.layer + layerAt(game.scene.ctx, holder.id, local(holder, pointer)), feeds };
}

export function noZone(game: Game, pointer: Pt) {
  return inside((game.scene.full ?? game.scene).nodes[0], pointer) ? 'That layer is hidden' : 'Blocks go on the board';
}

export type ZoneDraft = {
  tool: Placement;
  presentation: Presentation;
  range: Range;
  press: Pt;
  to?: Pt;
};

export function currentDraft(game: Game, view: View) {
  const d = view.zoneDraft;
  if (d && d.tool === view.placing && d.presentation === game.presentation && d.range === game.range) return d;
  view.zoneDraft = undefined;
}

export function pinCorner(game: Game, view: View, press: Pt): ZoneDraft | undefined {
  const tool = view.placing;
  if (!tool || !drawsZone(tool) || !holderAt(game.scene, press)) return;
  return view.zoneDraft = { tool, presentation: game.presentation, range: game.range, press };
}

export function drawTo(draft: ZoneDraft, camera: Camera, to: Pt) {
  draft.to = pastDragDistance((to.x - draft.press.x) * camera.scale, (to.y - draft.press.y) * camera.scale) ? to : undefined;
}

export type LandingAction = { plan?: LandingPlan; gesture: LandingGesture; refusal?: string };

export function placementOutcome(game: Game, view: View, pointer: Pt, values?: readonly LandingValue[]) {
  const d = currentDraft(game, view), at = d?.press ?? pointer;
  const target = placementAt(game, view, at);
  const gesture: LandingGesture = d?.to ? { kind: 'draw', box: {
    x: Math.min(at.x, d.to.x), y: Math.min(at.y, d.to.y), w: Math.abs(at.x - d.to.x), h: Math.abs(at.y - d.to.y),
  } } : { kind: 'click', at };
  const action: LandingAction = target && shows(game.scene.range, target.layer)
    ? { gesture, plan: game.exactLanding(view.placing!, target, values) }
    : { gesture, refusal: noZone(game, at) };
  return { ...action, target };
}

export function moveOutcome(game: Game, { id, grab, pointer }: NonNullable<View['moving']>, values?: readonly LandingValue[]): LandingAction {
  const holder = holderAt(game.scene, pointer, new Set([id]));
  const gesture: LandingGesture = { kind: 'move', at: pointer, grab };
  if (!holder) return { gesture, refusal: noZone(game, pointer) };
  const layer = holder.layer + layerAt(game.scene.ctx, holder.id, local(holder, pointer));
  return { gesture, plan: game.exactLanding({ kind: 'move', id }, { zone: holder.id, layer }, values) };
}

export function placementWash(game: Game, view: View, feeds?: End<Socket>, values?: readonly LandingValue[]) {
  const { scene } = game, id = view.moving?.id;
  const tool = id === undefined ? view.placing : { kind: 'move' as const, id };
  if (!tool) return [];
  const carried = new Set([id]);
  for (const v of (scene.full ?? scene).nodes) if (carried.has(v.holder) && v.holder !== undefined) carried.add(v.id);
  return mergeWash(scene.nodes.flatMap(v => {
    if (v.shape !== 'zone' || carried.has(v.id)) return [];
    const layer = feeds && portLayer(game.layers, feeds.node, feeds.port);
    const layers = layer !== undefined ? [layer] : Array.from({ length: v.banded ? 2 + v.islands.length : 1 }, (_, i) => v.layer + i);
    return layers.filter(l => shows(scene.range, l)).flatMap(layer => game.exactLanding(tool, { zone: v.id, layer, feeds }, values).wash());
  }));
}
