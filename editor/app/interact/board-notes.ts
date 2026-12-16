import type { Rect } from '../board.ts';
import type { Plug } from '../canvas/scene.ts';
import { needsWire } from '../canvas/render.ts';
import { shadeOf } from '../canvas/visible.ts';
import { overlap, placeTip, tipCard, viewport } from '../tip-card.ts';
import type { ScreenBox, Side } from '../tip-card.ts';
import type { Ctx } from '../view.ts';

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

  function moved(labelOpen: boolean | undefined, nameNote: boolean, unknownNote: boolean) {
    open.hidden = name.hidden = unknown.hidden = true;
    if (labelOpen === undefined && !nameNote) return;
    const scene = game.scene.full ?? game.scene;
    const clear = (q: Plug) => !shadeOf(game.scene.range, q.layer);
    const plugs = scene.nodes.flatMap(v => v.plugs).filter(clear);
    const frame = viewport(), board = svg.getBoundingClientRect();
    const { x, y, scale } = view.camera;
    const screen = (r: Rect): ScreenBox => {
      const left = board.left + (r.x - x) * scale, top = board.top + (r.y - y) * scale;
      return { left, top, right: left + r.w * scale, bottom: top + r.h * scale };
    };
    const anchor = (q: Plug) => screen(q.pill ?? { x: q.at.x - 6, y: q.at.y - 6, w: 12, h: 12 });
    const panels = [...document.querySelectorAll('.float')].map(el => el.getBoundingClientRect());
    const avoid = [...panels, ...scene.nodes.filter(v => v.shape === 'block').map(screen), ...plugs.flatMap(q => q.pill ? [screen(q.pill)] : [])];
    const show = (card: HTMLElement, q: Plug | undefined, sides: Side[], gap: number) => {
      if (!q) return;
      const target = anchor(q);
      if (!overlap(frame, target)) return;
      placeTip(card, target, { frame, sides, gap, avoid });
      avoid.push(card.getBoundingClientRect());
    };
    if (labelOpen) show(open, plugs.filter(needsWire).reduce<Plug | undefined>((a, b) => !a || b.at.y < a.at.y ? b : a, undefined), ['above', 'left', 'right', 'below'], 10);
    if (nameNote) show(name, scene.nodes[0]?.plugs.find(q => q.outlet?.kind === 'port' && q.showName && q.label && q.pill && clear(q)), ['below', 'right', 'left', 'above'], 28);
    if (labelOpen !== undefined && unknownNote) {
      const q = plugs.filter(q => q.pill && q.text?.includes('?')).sort((a, b) => b.at.y - a.at.y || b.at.x - a.at.x)
        .find(q => overlap(frame, anchor(q)));
      show(unknown, q, ['below', 'above', 'right', 'left'], 10);
      if (!unknown.hidden && getComputedStyle(unknown).visibility === 'visible'
        && !document.querySelector('dialog[open]:modal')) game.markUnknownNote();
    }
  }
  return { moved };
}
