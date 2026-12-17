// Why an action was refused, said briefly on the board where the player is
// looking: by the pointer, or by the focused part when a key did it.
import type { Game } from '../state.ts';
import { inline } from './dialog.ts';
import { placeTip, tipCard } from '../tip-card.ts';
import type { ScreenBox } from '../tip-card.ts';

const SHOWN_MS = 4000, GAP = 14;

export function setupRefusal(game: Game, svg: SVGSVGElement) {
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
      placeTip(preview.element, at!, { sides: ['above', 'below', 'right', 'left'] });
    },
    // Takes the game's message, so that a repeated refusal shows again.
    refresh() {
      if (!game.message) return;
      body.innerHTML = inline(game.message);
      game.message = '';
      const { x, y } = spot();
      // Clear of the notes already on the board, which say what still needs doing.
      const avoid: ScreenBox[] = [...document.querySelectorAll('.tip-card:not([hidden])')].filter(card => card !== note && card !== preview.element)
        .map(card => card.getBoundingClientRect());
      const part = lastAt && !byKey && x >= lastAt.left - GAP && x <= lastAt.right + GAP && y >= lastAt.top - GAP && y <= lastAt.bottom + GAP ? lastAt : undefined;
      // A refused move leaves the part where it was; the note stays off it as well.
      if (part && lastHome) avoid.push(lastHome);
      lastAt = lastHome = undefined;
      placeTip(note, part ?? new DOMRect(x, y, 0, 0), { gap: GAP, sides: ['above', 'below', 'right', 'left'], avoid });
      clearTimeout(timer);
      timer = window.setTimeout(hide, SHOWN_MS);
    },
  };
}
