// Pointer input on the board: pan, zoom, select, place, wire, move, resize.
import { pan, preset, toWorld, zoomAt } from '../camera.ts';
import { otherKind, parseOutlet, parseSocket, pendingPlug, plugAt, plugBounds, plugKey, plugNear, socketSelector, wireEnds } from './wire.ts';
import type { Plug } from './wire.ts';
import { canCap } from '../../edit.ts';
import type { End, Outlet } from '../../graph.ts';
import { plugOf, route } from '../canvas/scene.ts';
import type { LandingValue } from '../canvas/scene.ts';
import { inside } from '../canvas/geometry.ts';
import { shows } from '../canvas/visible.ts';
import { portLayer } from '../layers.ts';
import type { Pt } from '../board.ts';
import { currentDraft, drawTo, moveOutcome, pinCorner, placementOutcome } from './placement.ts';
import type { LandingAction } from './placement.ts';
import { cancelAction } from './keyboard.ts';
import { pastDragDistance } from './gesture.ts';
import type { Ctx } from '../view.ts';

export const RESIZE_STEP = 12;

// Zooms around the selected socket or block, or else the board's center.
export function zoomPreset(ctx: Ctx, scale: number) {
  const { view, game, svg } = ctx;
  const sel = view.selected;
  let anchor;
  if (sel?.kind === 'socket') {
    const el = svg.querySelector(socketSelector(sel.id, sel.socket));
    if (el) {
      const r = plugBounds(el), board = svg.getBoundingClientRect();
      anchor = toWorld(view.camera, r.left + r.width / 2 - board.left, r.top + r.height / 2 - board.top);
    }
  } else if (sel?.kind === 'node') {
    const v = game.scene.byId.get(sel.id);
    if (v) anchor = { x: v.x + v.w / 2, y: v.y + Math.min(v.h / 2, 120) };
  }
  view.camera = preset(view.camera, scale, svg.clientWidth, svg.clientHeight);
  if (anchor) {
    const s = view.camera.scale;
    view.camera = { scale: s, x: anchor.x - svg.clientWidth / 2 / s, y: anchor.y - svg.clientHeight / 2 / s };
  }
  ctx.draw();
}

export function setupBoard(ctx: Ctx, renameInput: (from: End<Outlet>) => boolean,
  values: () => readonly LandingValue[] | undefined = () => undefined) {
  const { svg, view, game } = ctx;
  const point = (e: { clientX: number; clientY: number }) => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const world = (e: { clientX: number; clientY: number }) => { const p = point(e); return toWorld(view.camera, p.x, p.y); };

  // Shift keeps the block chosen for another one.
  const commit = ({ gesture, plan, refusal }: LandingAction) => {
    if (plan) return plan.commit(gesture).id;
    game.message = refusal!;
  };
  const put = (shiftKey: boolean, action: LandingAction) => {
    if (!view.placing) return;
    view.zoneDraft = undefined;
    const id = commit(action);
    if (id !== undefined) {
      const build = view.placing.kind === 'build-from';
      if (build) view.selected = { kind: 'node', id };
      if (build || !shiftKey || view.feeding) { view.placing = null; view.carry.raise = 0; }
      view.feeding = null;
    }
    ctx.refresh();
  };
  const place = (e: { clientX: number; clientY: number; shiftKey: boolean }) => {
    if (!view.placing) return;
    view.carry.at = world(e);
    put(e.shiftKey, placementOutcome(game, view, view.carry.at, values()));
  };
  // Where the mouse or pen rests, followed over the whole page: a list that
  // closes may uncover the board under a pointer that does not move.
  let resting: { clientX: number; clientY: number } | null = null;
  const rest = (e: PointerEvent) => { resting = e.pointerType === 'touch' ? null : { clientX: e.clientX, clientY: e.clientY }; };
  addEventListener('pointermove', rest, true);
  addEventListener('pointerdown', rest, true);
  document.documentElement.addEventListener('pointerleave', () => { resting = null; });
  // Enter with the pointer over the build is a click there.
  const placeByEnter = (el: Element, shiftKey: boolean) => {
    if (resting && overBoard(resting) && inside((game.scene.full ?? game.scene).nodes[0], world(resting))) place({ ...resting, shiftKey });
    else placeByKey(el, shiftKey);
  };
  // Placing without a pointer goes into the zone of the socket being fed, else of
  // the focused target, else of the selection, else the whole build. The layout
  // finds free room there.
  const placeByKey = (el: Element, shiftKey: boolean) => {
    const full = game.scene.full ?? game.scene;
    const focused = plugAt(el)?.node ?? el.getAttribute('data-node') ?? el.getAttribute('data-resize') ?? el.getAttribute('data-cap')?.split('|')[0];
    const selected = view.selected && view.selected.kind !== 'wire' ? view.selected.id : undefined;
    let v = full.byId.get(view.feeding?.node ?? focused ?? selected ?? '') ?? full.nodes[0];
    while (v.shape !== 'zone' && v.holder !== undefined) v = full.byId.get(v.holder)!;
    const center = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const layer = view.feeding ? portLayer(game.layers, view.feeding.node, view.feeding.port) : v.layer;
    const blocked = !game.scene.byId.has(v.id) || !shows(game.scene.range, layer);
    view.carry.at = null;
    const gesture = { kind: 'auto', at: center } as const;
    put(shiftKey, blocked ? { gesture, refusal: 'That layer is hidden' } : {
      gesture, plan: game.exactLanding(view.placing!, { zone: v.id, layer, feeds: view.feeding ?? undefined }, values()),
    });
  };

  const cancelWire = () => { view.wiring = null; view.preview = null; };
  const finishWire = (target?: Plug) => {
    const start = pendingPlug(view.wiring);
    const ends = start && target && wireEnds(start, target);
    if (!ends) return false;
    cancelWire();
    // A wire into a Match can open its arms.
    game.wire(...ends); ctx.refresh();
    return true;
  };

  function capSocket(plug: Plug) {
    if (plug.kind !== 'socket') return false;
    const v = game.scene.byId.get(plug.node), n = v?.node, s = parseSocket(plug.key);
    if (!n || n.kind === 'lambda' || !('blueprint' in n) || !n.blueprint || !game.canBlueprint(n.id) || !s || !canCap(n, s)) return false;
    const q = plugOf(v, 'socket', plug.key);
    if (q?.wired && !q.capped) return false;
    cancelWire();
    view.selected = { kind: 'node', id: n.id };
    game.cap(n.id, s);
    ctx.refresh();
    return true;
  }

  const uncap = (el: Element) => {
    const key = el.closest('[data-cap]')?.getAttribute('data-cap');
    if (!key) return false;
    const plug = pendingPlug(`socket:${key}`);
    if (plug && !view.wiring) capSocket(plug);
    return true;
  };

  const anchor = (plug: Plug) => plugOf(game.scene.byId.get(plug.node), plug.kind, plug.key);
  const movePreview = (e: PointerEvent) => {
    if (!view.preview) return;
    const start = pendingPlug(view.wiring);
    const target = start && plugNear(svg, e, otherKind(start));
    const a = start && anchor(start), b = target && anchor(target);
    view.preview.to = b?.at ?? world(e);
    view.preview.path = a && b ? (a.outlet ? route(a.at, a.side, b.at, b.side) : route(b.at, b.side, a.at, a.side)) : undefined;
  };

  function choosePlug(plug: Plug, to?: { x: number; y: number }) {
    if (finishWire(plug)) return false;
    const pending = view.wiring;
    cancelWire();
    const key = plugKey(plug);
    if (pending === key) { ctx.draw(); return false; }
    if (!pending && !to && capSocket(plug)) return false;
    const at = anchor(plug)?.at;
    if (plug.kind === 'outlet') view.selected = { kind: 'node', id: plug.node, outlet: parseOutlet(plug.key) };
    view.wiring = key;
    view.preview = at && to ? { from: at, to, reverse: plug.kind === 'socket', dragging: true } : null;
    ctx.draw();
    return true;
  }

  function selectNode(id: string) {
    view.selected = { kind: 'node', id };
    cancelWire();
    ctx.draw();
  }

  type Origin = { x: number; y: number; moved: boolean; edges?: string };
  type Drag = Origin & ({ kind: 'pan' | 'wire' | 'resize'; id?: string; capOnClick?: boolean }
    | { kind: 'move'; id: string; grab: Pt }
    | { kind: 'divider'; id: string; min: number; max: number }
    | { kind: 'place-zone'; id?: never; pointerId: number });
  let drag: Drag | null = null;
  let lastOutletClick: { key: string; at: number; x: number; y: number } | undefined;
  const resizeAt = (d: Drag, p: Pt) => {
    const v = game.scene.byId.get(d.id!);
    if (!v) return;
    const edges = d.edges ?? 'se';
    const sides = { left: edges.includes('w'), top: edges.includes('n') };
    const least = game.leastSize(v.id, sides), by = deltaOf(d, p);
    const w = Math.max(least.w, v.w + (sides.left ? -by.x : edges.includes('e') ? by.x : 0));
    const h = Math.max(least.h, v.h + (sides.top ? -by.y : edges.includes('s') ? by.y : 0));
    return { id: v.id, x: sides.left ? v.x + v.w - w : v.x, y: sides.top ? v.y + v.h - h : v.y, w, h, sides };
  };
  const deltaOf = (d: Drag, p: Pt) => ({ x: (p.x - d.x) / view.camera.scale, y: (p.y - d.y) / view.camera.scale });

  let zoomFrame = 0;
  let targetScale = view.camera.scale;
  let lastFrame = view.camera;

  // Pointer moves are handled once per frame, with the latest position. A
  // press or release handles a pending move first.
  let moveFrame = 0, pendingMove: PointerEvent | null = null;
  const flushMove = () => {
    cancelAnimationFrame(moveFrame);
    moveFrame = 0;
    const e = pendingMove;
    pendingMove = null;
    if (e) move(e);
  };
  svg.addEventListener('pointermove', (e) => {
    // A right press during a drag arrives as a chord change on the same pointer.
    if (e.button === 2) { cancel(); return; }
    pendingMove = e;
    moveFrame ||= requestAnimationFrame(flushMove);
  });

  function control(t: Element) {
    const addPort = t.closest('[data-addport]')?.getAttribute('data-addport');
    if (addPort) { game.addPort(addPort); ctx.refresh(); return true; }
    const stepper = t.closest('[data-stepbuild], [data-stepnumber]');
    if (!stepper) return false;
    const build = stepper.hasAttribute('data-stepbuild');
    const id = stepper.getAttribute(build ? 'data-stepbuild' : 'data-stepnumber')!;
    const delta = stepper.getAttribute('data-delta') === '-1' ? -1 : 1;
    const steps = build ? game.buildSteps(id) : game.numberSteps(id);
    if (steps?.[delta < 0 ? 'less' : 'more']) {
      cancelWire();
      if (build) game.stepBuild(id, delta); else game.stepNumber(id, delta);
      ctx.refresh();
    }
    return true;
  }

  svg.addEventListener('pointerdown', (e) => {
    flushMove();
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    if (e.button === 2) { cancel(); return; }
    if (e.button !== 0 || drag) return;
    const t = e.target as Element;
    const p = point(e);
    const last = lastOutletClick;
    lastOutletClick = undefined;
    if (view.placing) {
      e.preventDefault();
      view.carry.at = world(e);
      if (!pinCorner(game, view, view.carry.at)) { place(e); return; }
      drag = { kind: 'place-zone', x: p.x, y: p.y, moved: false, pointerId: e.pointerId };
      svg.setPointerCapture(e.pointerId);
      ctx.draw();
      return;
    }
    const divider = t.closest('[data-divider]')?.getAttribute('data-divider');
    const range = divider && game.dividerRange(divider);
    if (divider && range) {
      drag = { kind: 'divider', id: divider, x: p.x, y: p.y, moved: false, ...range };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    const handle = t.closest('[data-resize]');
    const resizeId = handle?.getAttribute('data-resize');
    const underGrip = resizeId && !handle!.hasAttribute('data-over') ? document.elementsFromPoint(e.clientX, e.clientY).map(plugAt).find(Boolean) : undefined;
    if (resizeId && !underGrip && game.canResize(resizeId)) {
      drag = { kind: 'resize', x: p.x, y: p.y, moved: false, id: resizeId, edges: handle!.getAttribute('data-edges') ?? undefined };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (uncap(t) || control(t)) return;
    const pending = pendingPlug(view.wiring);
    const nid = t.closest('[data-node]')?.getAttribute('data-node');
    const part = nid ? game.scene.byId.get(nid) : undefined;
    const moveFace = part?.shape === 'block' || !!t.closest('[data-move-face]');
    const onPart = (part && part.kind !== 'machine') || t.closest('[data-wire]');
    const plug = underGrip ?? plugAt(t) ?? (pending || !onPart ? plugNear(svg, e, pending && otherKind(pending)) : undefined);
    if (plug) {
      const key = plugKey(plug);
      const outlet = plug.kind === 'outlet' && parseOutlet(plug.key);
      // The hit target is replaced between clicks, so use the outlet's key for double-clicks.
      if (outlet && last?.key === key && e.timeStamp - last.at < 450 && Math.hypot(p.x - last.x, p.y - last.y) < 6 &&
        renameInput({ node: plug.node, port: outlet })) return;
      if (choosePlug(plug, world(e))) {
        drag = { kind: 'wire', x: p.x, y: p.y, moved: false, capOnClick: !pending };
        svg.setPointerCapture(e.pointerId);
      }
      return;
    }
    const wid = t.closest('[data-wire]')?.getAttribute('data-wire');
    if (wid) { view.selected = { kind: 'wire', id: wid }; cancelWire(); ctx.draw(); return; }
    if (nid && moveFace && part?.kind !== 'arm') {
      if (!game.canMove(nid)) { selectNode(nid); return; }
      const at = world(e);
      drag = { kind: 'move', x: p.x, y: p.y, moved: false, id: nid, grab: { x: at.x - part!.x, y: at.y - part!.y } };
      svg.setPointerCapture(e.pointerId);
      selectNode(nid);
      return;
    }
    // A blueprint is selected from anywhere on it, floor included, to read its type.
    view.selected = part?.blueprint ? { kind: 'node', id: part.id } : null;
    cancelWire();
    drag = { kind: 'pan', x: p.x, y: p.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    ctx.draw();
  });

  function move(e: PointerEvent) {
    if (!drag && view.placing) {
      view.carry.at = world(e);
      ctx.draw(); return;
    }
    if (!drag) {
      if (view.preview && view.wiring) { movePreview(e); ctx.draw(); }
      return;
    }
    const p = point(e);
    if (pastDragDistance(p.x - drag.x, p.y - drag.y)) drag.moved = true;
    if (drag.kind === 'place-zone') {
      const draft = currentDraft(game, view);
      if (draft && drag.pointerId === e.pointerId) { drawTo(draft, view.camera, world(e)); ctx.draw(); }
    } else if (drag.kind === 'pan') {
      view.camera = pan(view.camera, p.x - drag.x, p.y - drag.y);
      drag.x = p.x; drag.y = p.y;
      ctx.draw();
    } else if (drag.kind === 'resize' && drag.moved) {
      view.resizing = resizeAt(drag, p) ?? null;
      ctx.draw();
    } else if (drag.kind === 'divider' && drag.moved) {
      view.dividing = { id: drag.id, dx: Math.max(drag.min, Math.min(drag.max, deltaOf(drag, p).x)) };
      ctx.draw();
    } else if (drag.kind === 'move' && drag.moved) {
      view.moving = { id: drag.id, grab: drag.grab, pointer: world(e) };
      ctx.draw();
    } else if (drag.kind === 'wire' && view.preview) {
      movePreview(e);
      ctx.draw();
    }
  }

  svg.addEventListener('pointerup', (e) => {
    flushMove();
    const d = drag;
    if (!d || (d.kind === 'place-zone' && d.pointerId !== e.pointerId)) return;
    drag = null;
    if (d.kind === 'place-zone') {
      const draft = currentDraft(game, view);
      if (!draft) { ctx.draw(); return; }
      drawTo(draft, view.camera, world(e));
      place(e);
      return;
    }
    const wasMoved = d.moved;
    const releasedFar = pastDragDistance(point(e).x - d.x, point(e).y - d.y);
    d.moved = releasedFar;
    if (d.kind === 'resize') {
      view.resizing = null;
      const r = d.moved && resizeAt(d, point(e));
      if (r) game.resize(r.id, r, r.sides, values());
      // A click on a blueprint's margin selects it, as one on the rest of it does.
      else if (d.id && game.scene.byId.get(d.id)?.blueprint) view.selected = { kind: 'node', id: d.id };
      ctx.refresh();
      return;
    }
    if (d.kind === 'divider') {
      view.dividing = null;
      if (d.moved) game.resizeDivider(d.id, deltaOf(d, point(e)).x);
      ctx.refresh();
      return;
    }
    if (d.kind === 'move') {
      view.moving = null;
      if (d.moved) commit(moveOutcome(game, { ...d, pointer: world(e) }, values()));
      view.carry.raise = 0;
      ctx.refresh();
      return;
    }
    if (d.kind === 'wire') {
      const start = pendingPlug(view.wiring);
      const target = start && plugNear(svg, e, otherKind(start));
      const tinyRelease = !pastDragDistance(point(e).x - d.x, point(e).y - d.y);
      if (!tinyRelease || (wasMoved && target)) {
        // A drag is about the wire, not about reading the outlet it began on.
        view.selected = null;
        if (start && !finishWire(target || undefined)) { cancelWire(); ctx.draw(); }
      } else {
        if (d.capOnClick && start && capSocket(start)) return;
        if (start?.kind === 'outlet') lastOutletClick = { key: plugKey(start), at: e.timeStamp, x: d.x, y: d.y };
        if (view.preview) view.preview.dragging = false;
        ctx.draw();
      }
    }
  });

  svg.addEventListener('pointerleave', () => { flushMove(); if (view.carry.at) { view.carry.at = null; ctx.draw(); } });
  function abortDrag() { cancelAnimationFrame(moveFrame); moveFrame = 0; pendingMove = null; drag = null; view.zoneDraft = undefined; view.moving = null; view.resizing = null; view.dividing = null; view.carry.raise = 0; cancelWire(); ctx.draw(); }
  svg.addEventListener('pointercancel', abortDrag);
  // Right click cancels: a drag in progress, else whatever Esc would.
  function cancel() { if (drag) abortDrag(); else cancelAction(ctx); }
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  svg.addEventListener('lostpointercapture', (e) => {
    if (drag?.kind !== 'place-zone' || drag.pointerId !== e.pointerId) return;
    drag = null; view.zoneDraft = undefined; ctx.draw();
  });

  function nudge(id: string, dx: number, dy: number) {
    const v = game.scene.byId.get(id);
    if (!v || drag) return;
    game.resize(id, { w: v.w + dx * RESIZE_STEP, h: v.h + dy * RESIZE_STEP }, undefined, values());
    ctx.refresh();
  }
  function activate(el: Element, shiftKey = false, byKey = false) {
    if (drag) return;
    if (view.placing) { (byKey ? placeByEnter : placeByKey)(el, shiftKey); return; }
    if (!el.hasAttribute('data-board-focus')) return;
    const id = el.getAttribute('data-resize');
    if (id) { nudge(id, 1, 1); return; }
    if (uncap(el) || control(el)) return;
    const plug = plugAt(el), node = el.getAttribute('data-node');
    if (plug) choosePlug(plug);
    else if (node) selectNode(node);
  }
  svg.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (e.key === 'Escape' && (drag?.kind === 'resize' || drag?.kind === 'divider')) {
      drag = null; view.resizing = null; view.dividing = null;
      e.preventDefault(); ctx.draw(); return;
    }
    const target = e.target as Element;
    const divider = target.getAttribute('data-divider');
    if (divider && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      if (!drag && !e.repeat) { game.resizeDivider(divider, e.key === 'ArrowLeft' ? -RESIZE_STEP : RESIZE_STEP); ctx.refresh(); }
      return;
    }
    const id = target.getAttribute('data-resize');
    if (id && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      if (!e.repeat) nudge(id, Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
        Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'));
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!e.repeat) activate(e.target as Element, e.shiftKey, true);
  });
  // Assistive technology may activate a button by sending a click without a press.
  svg.addEventListener('click', (e) => { if (e.detail === 0) activate(e.target as Element); });

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (drag?.kind === 'resize' || drag?.kind === 'divider' || drag?.kind === 'place-zone') return;
    const p = point(e);
    const start = view.camera;
    const from = zoomFrame && lastFrame === start ? targetScale : start.scale;
    cancelAnimationFrame(zoomFrame);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1;
    targetScale = zoomAt({ ...start, scale: from }, Math.exp(-e.deltaY * unit * 0.0015), p.x, p.y).scale;
    const begin = performance.now();
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 110;
    lastFrame = start;
    const tick = (now: number, first = false) => {
      zoomFrame = 0;
      if (view.camera !== lastFrame) return; // A preset, pan or new job takes precedence.
      const t = Math.min(1, (Math.max(0, now - begin) + 10) / duration);
      view.camera = lastFrame = zoomAt(start, (targetScale / start.scale) ** (1 - (1 - t) ** 3), p.x, p.y);
      ctx.draw(first);
      if (t < 1) zoomFrame = requestAnimationFrame(tick);
    };
    tick(begin, true);
  }, { passive: false });

  // A block dragged in from a list follows the pointer while over the board.
  const overBoard = (e: { clientX: number; clientY: number }) => Number.isFinite(e.clientX + e.clientY) && svg.contains(document.elementFromPoint(e.clientX, e.clientY));
  return {
    over: overBoard,
    carryTo(e: { clientX: number; clientY: number }) {
      view.carry.at = overBoard(e) ? world(e) : null;
      ctx.draw();
    },
    drop(e: { clientX: number; clientY: number; shiftKey: boolean }) {
      if (overBoard(e)) place({ clientX: e.clientX, clientY: e.clientY, shiftKey: false });
      else {
        view.placing = null; view.feeding = null; view.carry = { raise: 0, at: null };
        ctx.draw();
      }
    },
  };
}
