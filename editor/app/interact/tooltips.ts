import { CLOSED_START } from '../camera.ts';
import { overlap, placeTip, tipCard, viewport } from '../tip-card.ts';
import type { Side } from '../tip-card.ts';
import type { Ctx } from '../view.ts';
import { plugBounds, plugSelector } from './wire.ts';
import { inline } from './dialog.ts';

const TARGET = '[data-tip], [aria-description]';
const HOVER_MS = 220;

export function setupTooltips({ svg, view }: Ctx) {
  const { element, body } = tipCard('tip');
  element.id = 'editor-tooltip';
  element.hidden = true;
  document.body.append(element);
  let pointer: { x: number; y: number } | undefined;
  let hover: Element | null = null, described: Element | null = null;
  let since = 0, timer = 0, keyboard = true;
  let content = '';
  const find = (el: Element | null) => el?.closest(`button[data-tip]`) ?? el?.closest(TARGET) ?? null;
  function describe(el: Element | null) {
    if (described === el) return;
    if (described?.getAttribute('aria-describedby') === element.id) described.removeAttribute('aria-describedby');
    described = null;
    if (el && !el.hasAttribute('aria-describedby')) {
      described = el;
      el.setAttribute('aria-describedby', element.id);
    }
  }
  function pointed() {
    if (!pointer) return null;
    const { x, y } = pointer;
    const hit = document.elementFromPoint(x, y);
    const direct = find(hit);
    if (direct || !svg.contains(hit)) return direct;
    // Values are paint only: hovering one must not take pointer hits away from a pipe.
    for (const value of svg.querySelectorAll('[data-tip-passive]:not(.carried *, .rewired *)')) {
      const r = value.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom && getComputedStyle(value.closest('.zoom-detail') ?? value).opacity !== '0') return value;
    }
    return null;
  }
  const hide = () => { element.hidden = true; describe(null); };

  function update() {
    clearTimeout(timer);
    const modal = document.querySelector('dialog[open]:modal');
    const over = pointed();
    if (over !== hover) { hover = over; since = performance.now(); }
    const focus = keyboard && find(document.activeElement);
    const el = focus || hover;
    if (!el || (modal && !modal.contains(el)) || el.closest('.layer-obscured, [inert]')
      || (svg.contains(el) && (view.placing || view.moving || view.resizing || view.dividing || view.preview?.dragging))) {
      hide();
      return;
    }
    const wait = HOVER_MS - (performance.now() - since);
    if (!focus && wait > 0) {
      hide();
      timer = window.setTimeout(update, wait);
      return;
    }
    const port = el.matches(plugSelector);
    const formula = el.getAttribute('aria-description');
    const label = port && view.camera.scale < CLOSED_START ? el.getAttribute('aria-label') : null;
    const tip = el.getAttribute('data-tip');
    const text = port && (label || (focus && formula)) ? [label, formula ?? tip].filter(Boolean).join(' · ') : tip || formula;
    const r = port ? plugBounds(el) : el.getBoundingClientRect();
    if (!text || !overlap(r, viewport())) { hide(); return; }
    const key = el.getAttribute('data-tip-key');
    const code = port || !!formula && !tip;
    const next = JSON.stringify([text, key, code]);
    if (content !== next) {
      content = next;
      body.classList.toggle('tip-formula', code);
      if (code) body.textContent = text;
      else body.innerHTML = inline(text);
      if (key) {
        const kbd = document.createElement('kbd');
        kbd.textContent = key;
        body.append(kbd);
      }
    }
    // A card in a modal must be in the same top layer as its target.
    const host = modal ?? document.body;
    if (element.parentElement !== host) host.append(element);
    // One of a tight row or list names a side that leaves its neighbors in sight.
    const side = el.getAttribute('data-tip-side') as Side | null;
    placeTip(element, r, side ? { sides: [side] } : undefined);
    describe(focus && !formula ? el : null);
  }
  addEventListener('pointermove', e => {
    pointer = e.pointerType === 'mouse' && !e.buttons ? { x: e.clientX, y: e.clientY } : undefined;
    update();
  });
  document.documentElement.addEventListener('pointerleave', () => { pointer = undefined; update(); });
  addEventListener('pointerdown', () => { pointer = undefined; keyboard = false; update(); }, true);
  addEventListener('keydown', e => {
    keyboard = e.key !== 'Escape';
    if (!keyboard) { pointer = undefined; update(); }
  }, true);
  addEventListener('focusin', update);
  addEventListener('focusout', () => queueMicrotask(update));
  addEventListener('scroll', update, true);
  addEventListener('resize', update);
  return { moved: update };
}
