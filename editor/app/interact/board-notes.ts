import type { Rect } from '../board.ts';
import type { Plug, Scene } from '../canvas/scene.ts';
import { needsWire, valueRoom } from '../canvas/render.ts';
import { shadeOf } from '../canvas/visible.ts';
import { overlap, positionTip, tipCard, viewport } from '../tip-card.ts';
import type { ScreenBox, Side } from '../tip-card.ts';
import type { Ctx } from '../view.ts';
import { noteSpot } from './note-spot.ts';

const walls = ({ x, y, w, h }: Rect): Rect[] => [
  { x: x - 2, y: y - 2, w: w + 4, h: 4 }, { x: x - 2, y: y + h - 2, w: w + 4, h: 4 },
  { x: x - 2, y, w: 4, h }, { x: x + w - 2, y, w: 4, h },
];

export function setupBoardNotes({ game, view, svg, draw }: Ctx, overlay: HTMLElement) {
  const note = (kind: string, text: string) => {
    const { element, body } = tipCard('note');
    element.dataset.note = kind;
    body.textContent = text;
    element.hidden = true;
    overlay.append(element);
    return element;
  };
  const open = note('open', 'needs a pipe');
  const name = note('name', 'A name tells inputs of one type apart');
  const unknown = note('unknown', '? : type set by what you pipe');
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'tip-close'; close.textContent = '×';
  close.setAttribute('aria-label', 'Close note');
  close.onclick = () => { game.closeNameNote(); draw(); };
  name.append(close);

  let measured: Scene | undefined, taken: Rect[] = [];
  function moved(labelOpen: boolean | undefined, nameNote: boolean, unknownNote: boolean) {
    open.hidden = name.hidden = unknown.hidden = true;
    if (!labelOpen && !nameNote && (labelOpen === undefined || !unknownNote)) return;
    const scene = game.scene.full ?? game.scene, root = scene.nodes[0];
    if (!root) return;
    const clear = (q: Plug) => !shadeOf(game.scene.range, q.layer);
    const plugs = scene.nodes.flatMap(v => v.plugs).filter(clear);
    const viewBox = viewport(), board = svg.getBoundingClientRect();
    const { x, y, scale } = view.camera;
    const screen = (r: Rect): ScreenBox => {
      const left = board.left + (r.x - x) * scale, top = board.top + (r.y - y) * scale;
      return { left, top, right: left + r.w * scale, bottom: top + r.h * scale };
    };
    const floor = screen(root);
    const frame = {
      left: Math.max(floor.left, board.left, viewBox.left), top: Math.max(floor.top, board.top, viewBox.top),
      right: Math.min(floor.right, board.right, viewBox.right), bottom: Math.min(floor.bottom, board.bottom, viewBox.bottom),
    };
    if (measured !== scene) {
      measured = scene;
      const room = valueRoom(scene);
      taken = [...room.taken, ...room.runs.map(r => r.box), ...scene.nodes.slice(1).filter(v => v.shape !== 'block').flatMap(walls)];
    }
    const anchor = (q: Plug) => screen(q.pill ?? { x: q.at.x - 6, y: q.at.y - 6, w: 12, h: 12 });
    const shown = [...document.querySelectorAll('.float, #board :is([data-value], [data-outcome]) > rect:first-child')]
      .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
    const avoid = [...shown, ...taken.map(screen)].filter(b => overlap(frame, b));
    const show = (card: HTMLElement, targets: Plug[], sides: Side[]) => {
      const visible = targets.map(anchor).filter(target => overlap(frame, target));
      if (!visible.length) return;
      card.hidden = false;
      let best: { spot: NonNullable<ReturnType<typeof noteSpot>>; target: ScreenBox; maxWidth: string; cost: number } | undefined;
      // Prefer one line. Wrap a long note rather than send it far from its tag.
      for (const maxWidth of ['', '160px', '128px']) {
        card.style.maxWidth = maxWidth;
        const { width: w, height: h } = card.getBoundingClientRect();
        for (const target of visible) {
          const spot = noteSpot(target, { w, h }, frame, avoid, sides);
          if (!spot) continue;
          const cost = Math.sqrt(spot.distance) + (maxWidth ? 36 : 0);
          if (!best || cost < best.cost) best = { spot, target, maxWidth, cost };
          if (cost === 0) break;
        }
        if (best && best.cost <= 36) break;
      }
      if (!best) { card.hidden = true; return; }
      card.style.maxWidth = best.maxWidth;
      positionTip(card, best.spot.box.left, best.spot.box.top, best.target, best.spot.side);
      avoid.push(card.getBoundingClientRect());
    };
    if (nameNote) show(name, root.plugs.filter(q => q.outlet?.kind === 'port' && q.showName && q.label && q.pill && clear(q)), ['below', 'right', 'left', 'above']);
    if (labelOpen) show(open, plugs.filter(needsWire).sort((a, b) => a.at.y - b.at.y), ['above', 'left', 'right', 'below']);
    if (labelOpen !== undefined && unknownNote) {
      show(unknown, plugs.filter(q => q.pill && q.text?.includes('?')).sort((a, b) => b.at.y - a.at.y || b.at.x - a.at.x), ['below', 'above', 'right', 'left']);
      if (!unknown.hidden && getComputedStyle(unknown).visibility === 'visible'
        && !document.querySelector('dialog[open]:modal')) game.markUnknownNote();
    }
  }
  return { moved };
}
