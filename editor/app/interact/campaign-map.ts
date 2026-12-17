// The campaign map: every shift as a node on a floor plan, programs above
// proofs, with a side panel for the chosen shift. Menu → Jobs opens it.
import { needsOf } from '../../../campaign/needs.mjs';
import type { ProgressState } from '../../../campaign/needs.mjs';
import { esc } from '../canvas/render.ts';
import { layoutMap, NODE_H, NODE_W, opensOf, STATE_WORDS, trackOf } from '../campaign-map.ts';
import type { Game } from '../state.ts';
import { inline, plain } from './dialog.ts';

export interface MapHooks {
  openJob(c: number, i: number): void;
  replay(c: number, scene: string): void;
  menu(): void;
}

const TRACK_WORDS = { programs: 'Programs', proofs: 'Proofs' };

// `landing` is the shift whose last job the player has just left: once it is
// complete, the panel offers what that made ready.
export interface MapView { chosen?: number; landing?: number }

export function setupMap(game: Game, stars: () => boolean, hooks: MapHooks) {
  const dialog = document.getElementById('campaign-map') as HTMLDialogElement;
  const board = dialog.querySelector<HTMLElement>('#map-board')!;
  const side = dialog.querySelector<HTMLElement>('#map-side')!;
  const count = dialog.querySelector<HTMLElement>('#map-count')!;
  const key = dialog.querySelector<HTMLElement>('#map-key')!;
  dialog.querySelector<HTMLButtonElement>('#map-menu')!.onclick = () => hooks.menu();
  dialog.querySelector<HTMLButtonElement>('#map-close')!.onclick = () => dialog.close();

  // Dragging the floor plan pans it; a drag that began on a node does not choose it.
  const scroller = dialog.querySelector<HTMLElement>('#map-scroll')!;
  scroller.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType !== 'mouse') return;
    let x = e.clientX, y = e.clientY, moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) <= 4) return;
      moved = true;
      scroller.scrollLeft -= m.clientX - x; scroller.scrollTop -= m.clientY - y;
      x = m.clientX; y = m.clientY;
    };
    const end = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      if (moved) addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });

  let view: MapView = {};
  let fresh = new Set<number>();

  const solvedOf = (c: number) => game.outline[c].levels.filter((_, i) => game.isSolved(c, i)).length;
  const star = (c: number, i: number) => stars() && game.outline[c].levels[i].star ? ' ★' : '';
  // The name a mark's owner shows on hover: what it is and where it stands.
  const named = (title: string, state: ProgressState) => esc(`${plain(title)} · ${STATE_WORDS[state]}`);
  const mark = (state: ProgressState) => `<span class="mark ${state}"></span>`;

  function render() {
    const outline = game.outline;
    const states = game.topicStates();
    const chosen = view.chosen ?? view.landing ?? game.c;
    const layout = layoutMap(outline);
    const touching = (e: { from: number; to: number }) => e.from === chosen || e.to === chosen;
    const opening = (e: { from: number; to: number }) => view.landing !== undefined && e.from === view.landing && fresh.has(e.to);
    const edgeClass = (e: { from: number; to: number }) => opening(e) ? 'opens' : touching(e) ? 'hot' : states[e.from] === 'done' ? 'lit' : '';
    const edges = [...layout.edges].sort((a, b) => Number(touching(a)) + Number(opening(a)) - Number(touching(b)) - Number(opening(b)))
      .map((e) => `<path class="${edgeClass(e)}" d="${e.path}"/>`).join('');
    const lanes = layout.lanes.map((l) => `<div class="lane ${l.track}" style="top:${l.y}px;height:${l.height}px"><span class="lane-label">${TRACK_WORDS[l.track]}</span></div>`).join('');
    const nodes = layout.nodes.map(({ c, x, y, track }) => {
      const s = states[c], total = outline[c].levels.length, done = solvedOf(c);
      return `<button class="node ${s} ${track}${c === chosen ? ' chosen' : ''}${fresh.has(c) ? ' fresh' : ''}" data-shift="${c}" style="left:${x}px;top:${y}px;width:${NODE_W}px;height:${NODE_H}px"`
        + ` aria-label="${esc(plain(outline[c].title))}, ${STATE_WORDS[s]}, ${done} of ${total} levels" data-tip="${named(outline[c].title, s)}" aria-pressed="${c === chosen}">`
        + `<span class="head">${mark(s)}${fresh.has(c) ? '<span class="new">New</span>' : ''}</span>`
        + `<span class="name">${inline(outline[c].title)}</span>`
        + (s === 'started' && done ? `<span class="bar"><i style="width:${100 * done / total}%"></i></span>` : '') + '</button>';
    }).join('');
    board.style.width = `${layout.width}px`;
    board.style.height = `${layout.height}px`;
    board.innerHTML = `${lanes}<svg width="${layout.width}" height="${layout.height}" aria-hidden="true">${edges}</svg>${nodes}`;
    const complete = states.filter((s) => s === 'done').length;
    count.textContent = `${complete} / ${outline.length} topics`;
    // The key explains the marks now on screen, and no others.
    const ending = view.landing !== undefined && view.chosen === undefined;
    const shown = new Set([...states, ...ending ? [] : game.levelStates(chosen)]);
    key.innerHTML = (Object.keys(STATE_WORDS) as ProgressState[]).filter((s) => shown.has(s))
      .map((s) => `<span>${mark(s)}${STATE_WORDS[s]}</span>`).join('');
    side.innerHTML = ending ? landing(view.landing!, states) : panel(chosen, states);
    for (const b of dialog.querySelectorAll<HTMLButtonElement>('[data-shift]')) b.onclick = () => choose(Number(b.dataset.shift));
    for (const b of side.querySelectorAll<HTMLButtonElement>('[data-job]')) {
      const [c, i] = b.dataset.job!.split(':').map(Number);
      b.onclick = () => hooks.openJob(c, i);
    }
    for (const b of side.querySelectorAll<HTMLButtonElement>('[data-scene]')) {
      const [c, id] = b.dataset.scene!.split(':');
      b.onclick = () => hooks.replay(Number(c), id);
    }
  }

  function choose(c: number) {
    view = { ...view, chosen: c };
    render();
    dialog.querySelector<HTMLElement>(`#map-board [data-shift="${c}"]`)?.focus({ preventScroll: true });
  }

  // A shift in the side panel: a mark, its name and a note.
  const row = (c: number, states: ProgressState[], note: string) =>
    `<button class="row" data-shift="${c}" data-tip="${named(game.outline[c].title, states[c])}">${mark(states[c])}<span class="what">${inline(game.outline[c].title)}</span><span class="quiet">${note}</span></button>`;

  // What a completed shift has made ready.
  function landing(c: number, states: ProgressState[]) {
    const total = game.outline[c].levels.length;
    const now = opensOf(game.outline, c).filter((m) => states[m] === 'ready');
    return `<section class="float complete-card pad"><h2>${inline(game.outline[c].title)} complete</h2><p class="quiet">${solvedOf(c)} of ${total} levels</p></section>`
      + (now.length ? `<section class="float pad"><h3>Now ready</h3><div class="opened">${now.map((m) => row(m, states, `${game.outline[m].levels.length} levels`)).join('')}</div></section>` : '');
  }

  function panel(c: number, states: ProgressState[]) {
    const shift = game.outline[c], s = states[c], total = shift.levels.length, done = solvedOf(c);
    const allNeeds = needsOf(game.outline, c).map((id) => game.outline.findIndex((o) => o.id === id));
    const chips = allNeeds.length ? `<div class="chips"><span class="quiet">Needs</span>${allNeeds.map((m) =>
      `<button class="chip ${states[m]}" data-shift="${m}" data-tip="${named(game.outline[m].title, states[m])}">${mark(states[m])}<span>${inline(game.outline[m].title)}</span></button>`).join('')}</div>` : '';
    const scenes = (before: string) => (shift.scenes ?? []).filter((o) => o.before === before).map((o) =>
      `<li><button data-scene="${c}:${esc(o.id)}" class="scene-row" data-tip="${esc(plain(o.title ?? 'Opening'))}">▸ ${inline(o.title ?? 'Opening')}</button></li>`).join('');
    const levels = game.levelStates(c);
    const jobs = `<ol class="jobs">${shift.levels.map((job, i) => {
      const current = game.c === c && game.i === i;
      return `${scenes(job.id)}<li><button data-job="${c}:${i}" class="${levels[i]}" data-tip="${named(job.title, levels[i])}" data-tip-side="left"${current ? ' aria-current="true"' : ''}>${mark(levels[i])}<span class="num">${i + 1}.</span><span>${inline(job.title)}${star(c, i)}</span></button></li>`;
    }).join('')}${scenes('end')}</ol>`;
    const target = Math.max(0, shift.levels.findIndex((_, i) => !game.isSolved(c, i)));
    const go = s === 'done' ? '' : s === 'started' ? `Continue · Level ${target + 1}` : 'Start · Level 1';
    return `<section class="float pad topic ${s}"><div class="eyebrow">${TRACK_WORDS[trackOf(shift)].slice(0, -1)} topic · ${STATE_WORDS[s]}</div>`
      + `<h2>${inline(shift.title)}</h2>${chips}`
      + `<div class="jobcount"><span>${done} / ${total} levels</span><span class="bar"><i style="width:${100 * done / total}%"></i></span></div>`
      + `<div class="list">${jobs}</div>`
      // A topic not ready yet is playable, but is not the suggested move.
      + (go ? `<button class="${s === 'unready' ? '' : 'primary '}go" data-job="${c}:${target}" data-tip="${named(shift.levels[target].title, levels[target])}">${go}</button>` : '') + '</section>';
  }

  return {
    // Shows the map on the chosen shift, by default the open job's.
    show(next: MapView = {}) {
      view = next;
      fresh = new Set();
      if (next.landing !== undefined) {
        const states = game.topicStates();
        // A topic left unfinished shows its own panel.
        if (states[next.landing] !== 'done') view = { chosen: next.landing };
        else fresh = new Set(opensOf(game.outline, next.landing).filter((m) => states[m] === 'ready'));
      }
      render();
      if (!dialog.open) dialog.showModal();
      const at = view.chosen ?? view.landing ?? game.c;
      const node = dialog.querySelector<HTMLElement>(`#map-board [data-shift="${at}"]`);
      node?.scrollIntoView({ inline: 'center', block: 'nearest' });
      (dialog.querySelector<HTMLElement>('#map-side [aria-current], #map-side .go') ?? node)?.focus({ preventScroll: true });
    },
    close() { if (dialog.open) dialog.close(); },
    get isOpen() { return dialog.open; },
  };
}
