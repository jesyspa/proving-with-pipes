// Why an action was refused, said briefly on the board where the player is
// looking: by the pointer, or by the focused part when a key did it.
import type { Rect } from '../board.ts';
import type { Ctx } from '../view.ts';
import { inline } from './dialog.ts';
import { overlap, placeTip, positionTip, tipCard, viewport } from '../tip-card.ts';
import type { ScreenBox, Side } from '../tip-card.ts';
import { boardMarks } from './board-notes.ts';
import { NOTCH, noteSpot } from './note-spot.ts';

const SHOWN_MS = 4000, GAP = 14, SIDES: Side[] = ['above', 'below', 'right', 'left'];

// The closest spot GAP away from the target whose card and notch keep clear
// of everything in avoid: it slides along a side before trying the next.
export function refusalSpot(target: ScreenBox, size: { w: number; h: number }, frame: ScreenBox, avoid: readonly ScreenBox[]) {
  const reach = GAP - NOTCH;
  const near = { left: target.left - reach, top: target.top - reach, right: target.right + reach, bottom: target.bottom + reach };
  return noteSpot(near, size, frame, avoid, SIDES);
}

export function setupRefusal({ game, view, svg }: Ctx) {
  const { element: note, body } = tipCard('alert');
  note.id = 'refusal';
  note.role = 'status';
  const preview = tipCard('alert');
  preview.element.id = 'placement-refusal';
  preview.element.setAttribute('aria-hidden', 'true');
  note.hidden = preview.element.hidden = true;
  document.body.append(note, preview.element);
  let pointer: { x: number; y: number } | undefined, byKey = false, timer = 0;
  let previewMessage: string | undefined;
  // Where the refused part last showed, and where a moved part stays, so the note beside it can stay off both.
  let lastAt: ScreenBox | undefined, lastHome: ScreenBox | undefined;
  const hide = () => { note.hidden = true; clearTimeout(timer); };
  const follow = (e: PointerEvent) => { pointer = { x: e.clientX, y: e.clientY }; };
  addEventListener('pointerup', follow, true);
  addEventListener('pointerdown', (e) => { follow(e); byKey = false; lastAt = lastHome = undefined; hide(); }, true);
  addEventListener('keydown', () => { byKey = true; hide(); }, true);
  const spot = () => {
    if (!byKey && pointer) return pointer;
    const focused = document.activeElement;
    const r = (focused && focused !== svg && svg.contains(focused) ? focused : svg).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  return {
    moved(message?: string, at?: ScreenBox, home?: ScreenBox) {
      if (message && at) { lastAt = at; lastHome = home; }
      preview.element.hidden = !message || !at || !note.hidden;
      if (preview.element.hidden) return;
      if (previewMessage !== message) preview.body.innerHTML = inline(previewMessage = message!);
      placeTip(preview.element, at!, { sides: SIDES });
    },
    // Takes the game's message, so that a repeated refusal shows again.
    refresh() {
      if (!game.message) return;
      body.innerHTML = inline(game.message);
      game.message = '';
      const { x, y } = spot();
      // Clear of the notes already on the board, which say what still needs
      // doing, and of the board's own tags, blocks, pipes and outlines.
      const frame = viewport(), board = svg.getBoundingClientRect(), camera = view.camera;
      const screen = (r: Rect): ScreenBox => {
        const left = board.left + (r.x - camera.x) * camera.scale, top = board.top + (r.y - camera.y) * camera.scale;
        return { left, top, right: left + r.w * camera.scale, bottom: top + r.h * camera.scale };
      };
      const avoid: ScreenBox[] = [...document.querySelectorAll('.tip-card:not([hidden])')].filter(card => card !== note && card !== preview.element)
        .map(card => card.getBoundingClientRect());
      if (game.opened) avoid.push(...boardMarks(game.scene.full ?? game.scene).map(screen).filter(b => overlap(frame, b)));
      const part = lastAt && !byKey && x >= lastAt.left - GAP && x <= lastAt.right + GAP && y >= lastAt.top - GAP && y <= lastAt.bottom + GAP ? lastAt : undefined;
      // A refused move leaves the part where it was; the note stays off it as well.
      if (part && lastHome) avoid.push(lastHome);
      lastAt = lastHome = undefined;
      const target = part ?? new DOMRect(x, y, 0, 0);
      note.hidden = false;
      const clear = refusalSpot(target, { w: note.offsetWidth, h: note.offsetHeight }, frame, avoid);
      // A board too crowded for a clear spot gets the one that covers least.
      if (clear) positionTip(note, clear.box.left, clear.box.top, target, clear.side, clear.at);
      else placeTip(note, target, { frame, gap: GAP, sides: SIDES, avoid });
      clearTimeout(timer);
      timer = window.setTimeout(hide, SHOWN_MS);
    },
  };
}
