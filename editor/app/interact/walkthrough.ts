import { placeTip, stepCard, viewport } from '../tip-card.ts';
import type { ScreenBox } from '../tip-card.ts';
import type { Ctx } from '../view.ts';
import { plugBounds } from './wire.ts';

// A selector list gives separate cut-outs, e.g. for ports at opposite ends of the board.
const steps = {
  pipes: ['Pipes', 'Drag between ports or click them in turn. A pipe carries a value from an output port to an input port of the same type.', 'root-ports'],
  problems: ['Problems', 'Choose an entry to find its place on the board.', '#problems-box'],
  selected: ['Selected block', 'Click a block to see its details and actions. Drag it to move it.', '#selection-box', '#hover-actions'],
  blocks: ['Blocks', 'Choose a block, then click where it should go. You can also drag it straight onto the board.', '#palette:has([data-palette])'],
  hotkeys: ['Hotkeys', 'Use a number key to pick a block from the bar. Drag blocks onto the bar to change its slots.', '#hotbar'],
  blueprint: ['{control:Make blueprint}', 'Put this whole part on a pipe, so it can travel to another part of the board. An `Apply` block there takes the function from the pipe and applies it to its arguments.', '#blueprint[data-make]'],
  apply: ['{control:Use function}', 'Place an `Apply` block that is already piped to this function. Then pipe values into the block’s other inputs.', '#build'],
  count: ['`Apply` inputs', 'Use {control:+} to add another input, or {control:×} to remove the last unused one. With inputs left over, the `Apply` block sends out a function.', '[data-stepbuild]'],
  layers: ['Layers', 'Move the handles to set which layers you can see. The lower handle sets the bottom of the range, and the upper sets the top.', '#layer-range'],
  raise: ['{control:Raise} and {control:Lower}', 'Move the selected block up or down a layer without moving it sideways.', '#raise, #lower'],
} as const;

export type Step = keyof typeof steps;
export const tour = ['pipes', 'problems'] as const satisfies readonly Step[];
const arrivals = ['blocks', 'hotkeys', 'count', 'layers'] as const satisfies readonly Step[];
const onSelection = ['selected', 'blueprint', 'apply', 'raise'] as const satisfies readonly Step[];

export class WalkthroughRun {
  readonly ids: readonly Step[];
  private readonly mark: (ids: readonly Step[]) => void;
  index = 0;
  constructor(ids: readonly Step[], mark: (ids: readonly Step[]) => void) { this.ids = ids; this.mark = mark; }
  get step(): Step | undefined { return this.ids[this.index]; }
  next(skip: boolean) {
    const end = skip ? this.ids.length : this.index + 1;
    this.mark(this.ids.slice(this.index, end));
    this.index = end;
  }
}

export function unseenSteps(ids: readonly Step[], seen: (id: Step) => boolean, available: (id: Step) => boolean) {
  return ids.filter(id => !seen(id) && available(id));
}

function targetSelectors(id: Step, root: { id: string; ports: readonly { id: string }[] }): readonly string[] {
  if (id === 'pipes') {
    const input = root.ports.at(-1);
    return [...(input ? [`#board [data-outlet="${CSS.escape(`${root.id}|port:${input.id}`)}"]`] : []),
      `#board [data-socket="${CSS.escape(`${root.id}|result`)}"]`];
  }
  return steps[id].slice(2);
}

export function setupWalkthrough(ctx: Ctx, dialog: HTMLDialogElement, enabled: boolean) {
  const { game, view } = ctx;
  let ready = false, frame = 0, run: WalkthroughRun | undefined;
  let card: ReturnType<typeof stepCard> | undefined;
  let clickedId: string | undefined;
  const art = dialog.querySelector('svg')!;
  const mask = art.querySelector('mask')!, ring = art.querySelector('g')!;
  const intro = () => document.querySelector('#level-intro.shown');
  const bounds = (el: Element, includeTag: boolean): ScreenBox | undefined => {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('.layer-obscured')) return;
    const r = !includeTag && el.matches('[data-socket], [data-outlet]') ? plugBounds(el) : el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const left = Math.max(2, r.left - 4), right = Math.min(innerWidth - 2, r.right + 4);
    const top = Math.max(2, r.top - 4), bottom = Math.min(innerHeight - 2, r.bottom + 4);
    if (left < right && top < bottom) return { left, right, top, bottom };
  };
  function targets(id: Step) {
    if (!enabled || !ready) return [];
    const root = game.machine.nodes.find(n => n.kind === 'machine')!;
    let build: string | null = null;
    const boxes = targetSelectors(id, root).map(selector =>
      [...document.querySelectorAll(selector)].flatMap(el => {
        const box = bounds(el, id === 'pipes');
        if (!box) return [];
        if (id === 'count') {
          const owner = el.getAttribute('data-stepbuild');
          build ??= owner;
          if (owner !== build) return [];
        }
        return [box];
      }));
    if (id === 'selected') return boxes.flat();
    return boxes.every(group => group.length) ? boxes.flat() : [];
  }
  const available = (id: Step) => targets(id).length > 0;
  const close = () => {
    run = undefined; card?.element.remove(); card = undefined;
    if (dialog.open) dialog.close();
  };
  function layout(boxes: ScreenBox[]) {
    const rects = boxes.map(({ left, top, right, bottom }) =>
      `<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" rx="8"/>`).join('');
    mask.innerHTML = `<rect width="100%" height="100%" fill="white"/>${rects}`;
    ring.innerHTML = rects;
    placeTip(card!.element, boxes[0], { frame: viewport(), gap: 12, avoid: boxes.slice(1) });
  }
  function show() {
    if (!run?.step) return close();
    const id = run.step, boxes = targets(id);
    if (!boxes.length) return close();
    const [title, text] = steps[id], total = run.ids.length;
    card?.element.remove();
    card = stepCard({
      title, text, pager: total > 1 ? `${run.index + 1} of ${total}` : 'New here',
      next: total === 1 ? 'Got it' : run.index + 1 === total ? 'Done' : 'Next',
      onNext: () => finish(false), onSkip: total > 1 ? () => finish(true) : undefined,
    });
    card.element.dataset.step = id;
    card.element.querySelector('h2')!.id = 'walkthrough-title';
    dialog.append(card.element);
    if (!dialog.open) dialog.showModal();
    layout(boxes);
    card.next.focus({ preventScroll: true });
  }
  function finish(skip: boolean) { run?.next(skip); show(); }
  function start(ids: readonly Step[]) {
    if (!ids.length || run) return;
    run = new WalkthroughRun(ids, game.markSteps);
    show();
  }
  function scan() {
    if (!enabled || !ready || intro()) return;
    if (run?.step) {
      const boxes = targets(run.step);
      if (boxes.length) layout(boxes); else close();
      return;
    }
    if (document.querySelector('dialog:modal')) return;
    if (view.moving || view.placing || view.resizing || view.dividing || view.preview?.dragging) return;
    const opening = game.shift.chapter.id === 'Functions' && game.i === 0;
    const first = opening ? unseenSteps(tour, game.sawStep, available) : [];
    if (first.length) return start(first);
    const selected = clickedId !== undefined && view.selected?.id === clickedId;
    clickedId = undefined;
    const selectionSteps = selected ? onSelection.filter(id =>
      id !== 'selected' || (view.selected?.kind === 'node' && !view.selected.outlet && targets(id).length === 2)) : [];
    start(unseenSteps([...arrivals, ...selectionSteps], game.sawStep, available));
  }
  function changed() {
    if (!enabled || !ready || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; scan(); });
  }
  dialog.addEventListener('pointerdown', e => {
    if (!card?.element.contains(e.target as Node)) e.preventDefault();
  });
  dialog.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) finish(false);
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); finish(true); });
  document.addEventListener('close', changed, true);
  window.addEventListener('resize', changed);
  return {
    available, changed,
    reset() { ready = false; clickedId = undefined; close(); },
    open() { ready = true; changed(); },
    selected(id: string) { clickedId = id; changed(); },
    afterIntro() { scan(); return dialog.open; },
    replay(ids: readonly Step[]) { start(ids.filter(available)); },
  };
}
