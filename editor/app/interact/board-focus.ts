import { pan } from '../camera.ts';
import type { Ctx } from '../view.ts';
import { plugAt, plugBounds, plugKey, plugSelector } from './wire.ts';

const targets = `[data-node], [data-cap], ${plugSelector}`;
const labelOf = (title: string, label: string) => `${label}, ${title}`;

// Labels board targets and restores focus after a redraw.
export function setupBoardFocus({ game, view, svg, draw }: Ctx, layer: SVGGElement) {
  let restoring = false;
  let job = game.jobKey();
  const bounds = (el: Element) => el.matches(plugSelector) ? plugBounds(el) : el.getBoundingClientRect();
  const outside = (r: DOMRect, b: DOMRect) => r.bottom <= b.top || r.top >= b.bottom || r.right <= b.left || r.left >= b.right;

  svg.addEventListener('focusin', (event) => {
    if (restoring) return;
    const el = event.target as Element;
    if (el.hasAttribute('data-board-focus')) {
      const r = bounds(el), b = svg.getBoundingClientRect();
      if (outside(r, b)) {
        view.camera = pan(view.camera, b.left + b.width / 2 - r.left - r.width / 2, b.top + b.height / 2 - r.top - r.height / 2);
        draw();
        return;
      }
    }
  });

  function scene(markup: string) {
    const key = job === game.jobKey() ? document.activeElement?.getAttribute('data-board-focus') : null;
    job = game.jobKey();
    layer.innerHTML = markup;
    for (const el of layer.querySelectorAll<SVGElement>(targets)) {
      if (el.closest('.layer-obscured')) continue;
      const cap = el.getAttribute('data-cap');
      const plug = plugAt(el);
      const node = game.scene.byId.get(plug?.node ?? cap?.split('|')[0] ?? el.getAttribute('data-node')!);
      if (!node) continue;
      // The whole build is titled by the job's id, which a player never sees.
      const title = node.kind === 'machine' ? 'the board' : node.title;
      const out = node.plugs.find(q => q.outlet?.kind === 'out');
      let label = title, formula = out?.type;
      if (cap) {
        const row = node.plugs.find(r => r.socket && r.key === cap.split('|')[1]);
        label = `Uncap ${row?.label || title}`;
        formula = row?.type;
      } else if (plug) {
        const row = plug.kind === 'outlet' ? node.plugs.find(r => r.outlet?.kind === 'port' && r.key === plug.key)
          : node.plugs.find(r => r.socket && r.key === plug.key);
        if (plug.kind === 'outlet') {
          label = row ? labelOf(`parameter ${row.label}`, 'Output') : labelOf(title, 'Output');
          formula = row ? row.type : out?.type;
        } else {
          // An unnamed argument counts among its own kind: type arguments apart.
          const kin = node.plugs.filter((r) => r.socket?.kind === 'arg' && (r.sort === undefined) === (row?.sort === undefined));
          const nth = kin.length > 1 ? ` ${kin.indexOf(row!) + 1}` : '';
          const name = row?.label || (plug.key.startsWith('arg:') ? `${row?.sort === undefined ? '' : 'type '}argument${nth}` : plug.key);
          label = title ? labelOf(title, `${name} input`) : `${name} input`;
          formula = row?.type;
        }
      }
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', label);
      // A type not known yet tells nothing, so it gets no tooltip.
      if (formula && formula !== '?') el.setAttribute('aria-description', formula);
      el.dataset.boardFocus = cap ? `cap:${cap}` : plug ? plugKey(plug) : `node:${node.id}`;
    }
    for (const el of layer.querySelectorAll<SVGElement>('.resize-grip, .add-port')) {
      const control = ['resize', 'addport', 'stepnumber', 'stepbuild'].find(kind => el.hasAttribute(`data-${kind}`))!;
      el.dataset.boardFocus = `${control}:${el.getAttribute(`data-${control}`)}:${el.dataset.delta ?? ''}`;
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.dataset.tip!);
    }
    if (key) {
      restoring = true;
      (svg.querySelector<SVGElement>(`[data-board-focus="${CSS.escape(key)}"]`) ?? svg).focus({ preventScroll: true });
      restoring = false;
    }
  }
  return { scene };
}
