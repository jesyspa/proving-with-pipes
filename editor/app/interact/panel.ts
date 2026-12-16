// The job's place and instructions beside the board.
import type { Game } from '../state.ts';
import { inline, prose } from './dialog.ts';

// Where the open job stands in its topic: one segment per level.
export function renderProgress(game: Game, el: HTMLElement, shown: boolean) {
  el.hidden = !shown;
  if (!shown) return;
  const { title, levels } = game.outline[game.c];
  const segments = levels.map((_, i) =>
    `<span${game.isSolved(game.c, i) ? ' class="done"' : ''}${i === game.i ? ' aria-current="step"' : ''}></span>`);
  el.innerHTML = `<p><span>${inline(title)}</span><span>level ${game.i + 1} of ${levels.length}</span></p><div aria-hidden="true">${segments.join('')}</div>`;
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
