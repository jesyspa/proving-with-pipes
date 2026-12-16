import { behaviorCopy as copy } from '../../../campaign/behavior.mjs';
import { codeRef } from '../../../campaign/text.mjs';
import { inlinePictures } from '../canvas/picture.ts';
import type { Game } from '../state.ts';
import { inline } from './dialog.ts';

type Spec = ReturnType<Game['shift']['target']>;

export function renderBehavior(target: HTMLElement, spec: Spec | undefined) {
  target.hidden = !spec || (!spec.goal && !spec.examples.length);
  const claim = spec?.claim ? ` ${inline(codeRef(spec.claim))}` : '';
  const reading = spec?.reading ? ` — “${inline(spec.reading)}”` : '';
  target.innerHTML = target.hidden || !spec ? '' : `<p><b>${copy.goal}</b> ${inline(spec.goal.charAt(0).toLowerCase() + spec.goal.slice(1))}${claim}${reading}</p>`
    + (spec.examples.length ? `<details><summary>${copy.examples}</summary><ul>${spec.examples.map((e) =>
      `<li><code>${inlinePictures(`${e.input} ${'arrow' in e ? '→' : '='} ${e.expected}`)}</code></li>`).join('')}</ul></details>` : '');
}

export function setupBehavior(game: Game, target: HTMLElement) {
  return { open: () => renderBehavior(target, game.shift.target(game.i)) };
}
