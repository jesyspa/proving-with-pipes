// The job's place and instructions beside the board.
import { STATE_WORDS } from '../campaign-map.ts';
import { esc } from '../canvas/render.ts';
import type { Game } from '../state.ts';
import { inline, plain, prose } from './dialog.ts';

// The segments as last written: rewriting unchanged ones would drop focus.
const written = new WeakMap<HTMLElement, string>();

// Where the open job stands in its topic: one segment per level, which opens it.
export function renderProgress(game: Game, el: HTMLElement, shown: boolean) {
  el.hidden = !shown;
  if (!shown) return;
  const { title, levels } = game.outline[game.c];
  const states = game.levelStates(game.c);
  const segments = levels.map((level, i) => {
    const name = esc(`Level ${i + 1}: ${plain(level.title)} · ${STATE_WORDS[states[i]]}`);
    return `<button type="button" class="segment ${states[i]}" data-level="${i}" data-tip="${name}" aria-label="${name}"${i === game.i ? ' aria-current="step"' : ''}><i></i></button>`;
  });
  const html = `<p><span>${inline(title)}</span><span>level ${game.i + 1} of ${levels.length}</span></p><div>${segments.join('')}</div>`;
  if (written.get(el) !== html) written.set(el, el.innerHTML = html);
}

export function renderJob(game: Game, el: HTMLElement) {
  const job = game.job;
  el.hidden = !job.intro;
  el.innerHTML = `<div class="prose">${prose(job.intro ?? '')}</div>`;
}

// The title and goal that stand over a board as its level opens.
export function renderIntro(el: HTMLElement, title: string, goal: HTMLElement) {
  el.querySelector('h2')!.innerHTML = inline(title);
  el.querySelector('p')!.innerHTML = goal.innerHTML;
}
