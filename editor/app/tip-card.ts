import { inline } from './interact/dialog.ts';

export type TipKind = 'step' | 'note' | 'tip' | 'alert';
export type Side = 'above' | 'below' | 'left' | 'right';
export type ScreenBox = Pick<DOMRectReadOnly, 'left' | 'top' | 'right' | 'bottom'>;
export const viewport = (): ScreenBox => ({ left: 8, top: 8, right: innerWidth - 8, bottom: innerHeight - 8 });
export const overlap = (a: ScreenBox, b: ScreenBox) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const midX = (r: ScreenBox) => (r.left + r.right) / 2;
const midY = (r: ScreenBox) => (r.top + r.bottom) / 2;

export function tipCard(kind: TipKind) {
  const element = document.createElement('div');
  element.className = `tip-card tip-${kind}`;
  if (kind === 'tip') element.role = 'tooltip';
  if (kind === 'alert') element.innerHTML = '<span class="tip-mark" aria-hidden="true">!</span>';
  const body = document.createElement('div');
  body.className = 'tip-body';
  element.append(body);
  return { element, body };
}

// The walkthrough owns sequencing and focus; the card owns only presentation.
export function stepCard(step: { pager: string; title: string; text: string; next: string; onNext(): void; onSkip?: () => void }) {
  const { element, body } = tipCard('step');
  body.innerHTML = '<div class="tip-pager"></div><h2></h2><p></p><div class="tip-actions"></div>';
  body.querySelector('.tip-pager')!.textContent = step.pager;
  body.querySelector('h2')!.innerHTML = inline(step.title);
  body.querySelector('p')!.innerHTML = inline(step.text);
  const actions = body.querySelector('.tip-actions')!;
  const button = (text: string, style: string, click: () => void) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = style; el.textContent = text; el.onclick = click;
    actions.append(el);
    return el;
  };
  if (step.onSkip) button('Skip tour', 'tip-skip', step.onSkip);
  const next = button(step.next, 'primary', step.onNext);
  return { element, next };
}

export function positionTip(card: HTMLElement, left: number, top: number, target: ScreenBox, side: Side, notchAt?: number) {
  const across = side === 'above' || side === 'below';
  card.dataset.side = side;
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  card.style.setProperty('--notch-at', `${notchAt ?? clamp(across ? midX(target) - left : midY(target) - top, 12, (across ? card.offsetWidth : card.offsetHeight) - 12)}px`);
}

export function placeTip(card: HTMLElement, target: ScreenBox, {
  frame = viewport(), sides = ['below', 'above', 'right', 'left'] as Side[], gap = 9, avoid = [] as ScreenBox[],
} = {}) {
  card.hidden = false;
  const w = card.offsetWidth, h = card.offsetHeight;
  const places = sides.map(side => {
    const x = side === 'left' ? target.left - w - gap : side === 'right' ? target.right + gap : midX(target) - w / 2;
    const y = side === 'above' ? target.top - h - gap : side === 'below' ? target.bottom + gap : midY(target) - h / 2;
    const left = clamp(x, frame.left, frame.right - w), top = clamp(y, frame.top, frame.bottom - h);
    const box = { left, top, right: left + w, bottom: top + h };
    const cost = Math.abs(left - x) + Math.abs(top - y) + 2 * overlap(box, target) + avoid.reduce((sum, b) => sum + overlap(box, b), 0);
    return { side, left, top, cost };
  });
  const { left, top, side } = places.reduce((a, b) => b.cost < a.cost ? b : a);
  positionTip(card, left, top, target, side);
}
