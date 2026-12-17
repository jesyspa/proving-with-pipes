// The full-screen player: one beat at a time, a caption under a board.
import type { Scene } from '../../../campaign/schema.mjs';
import type { Shift } from '../../level.ts';
import type { Rect } from '../board.ts';
import { openingScale } from '../canvas/framing.ts';
import type { BoardPose, SceneLanding } from '../canvas/framing.ts';
import type { Palette } from '../canvas/theme.ts';
import { esc } from '../canvas/render.ts';
import { inline, plain, prose } from '../interact/dialog.ts';
import { drawBoard, sceneLayout } from './draw.ts';

export function setupScenes(dialog: HTMLDialogElement, palette: () => Palette) {
  dialog.innerHTML = `<div class="scene-stage"></div><div class="scene-caption prose" aria-live="polite"></div>
    <div class="scene-controls"><span class="scene-dots" role="group" aria-label="Steps"></span>
      <button type="button" data-step="back">Back</button><button type="button" data-step="skip">Skip</button>
      <button type="button" data-step="next" class="primary"></button></div>`;
  const stage = dialog.querySelector<HTMLElement>('.scene-stage')!;
  const caption = dialog.querySelector<HTMLElement>('.scene-caption')!;
  const dots = dialog.querySelector<HTMLElement>('.scene-dots')!;
  const button = (step: string) => dialog.querySelector<HTMLButtonElement>(`[data-step="${step}"]`)!;
  let playing: { shift: Shift; number: number; scene: Scene; beat: number; last: string; tall: boolean; layout: ReturnType<typeof sceneLayout>; done(from?: BoardPose): void } | undefined;
  let floor: Rect | undefined;

  function show() {
    const { shift, scene, beat, last, tall, layout } = playing!;
    const { text, subject } = scene.beats[beat];
    const placed = layout.beats[beat];
    // With nothing for the stage, the text takes it.
    dialog.classList.toggle('boardless', !placed && !(scene.card && beat === 0));
    // One beat with a tall board puts the text beside them all, so it stays put.
    dialog.classList.toggle('tall', !!placed && tall);
    // Keep the title's slot after it is hidden, so the SVG viewport stays still too.
    stage.classList.toggle('titled', !!scene.card);
    stage.innerHTML = scene.card ? `<div class="scene-card"${beat === 0 ? '' : ' aria-hidden="true"'}><p>Topic</p><h2>${inline(shift.chapter.title)}</h2></div>` : '';
    floor = undefined;
    if (placed) {
      const drawing = drawBoard(shift, shift.anchor(scene.before), placed.board, palette(), { subject });
      floor = drawing.floor;
      const note = plain(subject?.callout ?? '');
      const accessible = note ? `role="img" aria-label="${esc(note)}"` : 'aria-hidden="true"';
      stage.insertAdjacentHTML('beforeend', `<svg class="scene-board" ${accessible} viewBox="${placed.viewBox}" xmlns="http://www.w3.org/2000/svg">${drawing.markup}${drawing.animation}${drawing.callout}</svg>`);
      // Let the stage shrink the SVG, but not enlarge its viewBox past opening scale.
      const svg = stage.querySelector('svg')!;
      svg.style.maxWidth = `${svg.viewBox.baseVal.width * openingScale()}px`;
      svg.style.maxHeight = `${svg.viewBox.baseVal.height * openingScale()}px`;
    }
    // Every caption of the scene takes the same place, the current one shown,
    // so the caption area is the height of the longest and the board keeps its scale.
    caption.innerHTML = scene.beats.map((b, i) => i === beat ? `<div class="scene-line">${prose(text)}</div>`
      : `<div class="scene-line" aria-hidden="true">${prose(b.text)}</div>`).join('');
    for (const [i, dot] of [...dots.children].entries()) {
      if (i === beat) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute('aria-current');
    }
    button('back').disabled = beat === 0;
    button('next').textContent = beat === scene.beats.length - 1 ? last : 'Next';
  }

  function finish() {
    const current = playing;
    if (!current) return;
    const svg = dialog.open ? stage.querySelector<SVGSVGElement>('svg') : null;
    const screen = svg?.getScreenCTM();
    let from: BoardPose | undefined;
    if (floor && svg && screen && screen.a > 0) {
      const center = svg.createSVGPoint();
      center.x = floor.x + floor.w / 2;
      center.y = floor.y + floor.h / 2;
      from = { floor, center: center.matrixTransform(screen), scale: screen.a };
    }
    playing = undefined;
    dialog.close();
    current.done(from);
  }

  function step(by: number) {
    if (!playing || !by) return;
    const beat = playing.beat + by;
    if (beat >= playing.scene.beats.length) finish();
    else if (beat >= 0) { playing.beat = beat; show(); }
  }

  dialog.addEventListener('click', (event) => {
    const target = event.target as Element;
    const pressed = target.closest<HTMLElement>('[data-step]')?.dataset.step;
    const dot = target.closest<HTMLElement>('[data-beat]')?.dataset.beat;
    if (pressed === 'skip') finish();
    else step(dot !== undefined && playing ? Number(dot) - playing.beat : pressed === 'back' ? -1 : 1);
    if (playing) dialog.focus();
  });
  dialog.addEventListener('keydown', (event) => {
    // A focused button keeps its own Space.
    const back = event.key === 'ArrowLeft';
    if (!back && event.key !== 'ArrowRight' && !(event.key === ' ' && event.target === dialog)) return;
    event.preventDefault();
    if (!event.repeat) step(back ? -1 : 1);
  });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
  dialog.addEventListener('close', () => { if (!dialog.open) finish(); });

  // Plays `scene` of the shift numbered `number`; `last` names the button
  // that leaves its final beat. On finish or skip, return the board's screen pose if it showed one.
  return (shift: Shift, number: number, scene: Scene, last: string, landing?: SceneLanding) => new Promise<BoardPose | undefined>((done) => {
    finish();
    const layout = sceneLayout(shift, shift.anchor(scene.before), scene.beats, scene.card, landing);
    const { frame, insets } = layout;
    const tall = !!frame && frame.h > frame.w;
    // Leave room for the incoming controls on every beat, not just at the cut.
    for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
      stage.style.setProperty(`--landing-${edge}`, `${insets?.[edge] ?? 0}px`);
    }
    playing = { shift, number, scene, beat: 0, last, tall, layout, done };
    dialog.setAttribute('aria-label', plain(scene.title ?? shift.chapter.title));
    dots.innerHTML = scene.beats.map((_, i) => {
      const name = `Step ${i + 1} of ${scene.beats.length}`;
      return `<button type="button" data-beat="${i}" data-tip="${name}" data-tip-side="above" aria-label="${name}"><i></i></button>`;
    }).join('');
    show();
    dialog.showModal();
    dialog.focus();
  });
}
