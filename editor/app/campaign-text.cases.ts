import assert from 'node:assert/strict';
import test from 'node:test';
import { drawBubble } from './scenes/bubble.ts';
import { PALETTES } from './canvas/theme.ts';
import { renderBehavior } from './interact/behavior.ts';
import { setupMap } from './interact/campaign-map.ts';
import { setupDialog } from './interact/dialog.ts';
import { labelHTML } from './interact/examples.ts';
import { renderIntro, renderJob, renderProgress } from './interact/panel.ts';
import type { Game } from './state.ts';

// Stands in for an element: what is written to it, and a child for each selector.
function fake(): any {
  const children = new Map<string, unknown>();
  const child = (selector: string) => children.get(selector) ?? children.set(selector, fake()).get(selector);
  return {
    innerHTML: '', style: {}, dataset: {}, attributes: {} as Record<string, string>,
    classList: { add() {}, remove() {}, toggle() {} },
    querySelector: child, querySelectorAll: () => [],
    addEventListener() {}, replaceChildren() {}, showModal() {}, focus() {}, scrollIntoView() {},
    setAttribute(name: string, value: string) { this.attributes[name] = value; },
  };
}

// Every place that shows campaign text marks its code the same way.
const marked = (html: string, count = 1) => {
  assert.ok(!html.includes('`'), html);
  assert.equal(html.split('<code').length - 1, count, html);
};

test('the goal line, the level panel and the title over the board mark code', () => {
  const target = fake(), job = fake(), progress = fake(), intro = fake();
  renderBehavior(target, { goal: 'Take `a`.', claim: '', reading: 'all `b`', examples: [] });
  marked(target.innerHTML, 2);
  const game = { job: { intro: 'Use `a` with {control:Go}.' }, outline: [{ title: '`T`', levels: [{}] }], c: 0, i: 0, isSolved: () => false } as unknown as Game;
  renderJob(game, job);
  renderProgress(game, progress, true);
  renderIntro(intro, '`Title`', target);
  for (const el of [job, progress, intro.querySelector('h2')]) marked(el.innerHTML);
  assert.match(job.innerHTML, /<span class="control-ref">/);
  assert.equal(intro.querySelector('p').innerHTML, target.innerHTML);
});

test('dialog headings and authored example labels mark code', () => {
  const dialog = fake();
  dialog.open = true;
  setupDialog(dialog).show('Solved: `a`', '', []);
  marked(dialog.querySelector('#dialog-title').innerHTML);
  marked(labelHTML('No `[]` here'));
});

test('the campaign map marks code in topic, level and scene titles', (t) => {
  const dialog = fake();
  const had = globalThis.document;
  globalThis.document = { getElementById: () => dialog } as unknown as Document;
  t.after(() => { globalThis.document = had; });
  const level = { id: 'l', title: '`L`' };
  const outline = [{ id: 'a', title: '`A`', needs: [], levels: [level] },
    { id: 'b', title: '`B`', needs: ['a'], levels: [level], scenes: [{ id: 's', before: 'l', title: '`S`' }] }];
  const game = { outline, c: 1, i: 0, freePlay: true, isSolved: () => false } as unknown as Game;
  setupMap(game, () => false, { openJob() {}, replay() {}, menu() {} }).show();
  const board = dialog.querySelector('#map-board').innerHTML, side = dialog.querySelector('#map-side').innerHTML;
  marked(board, 2);
  // The topic's heading, the topic it needs, its scene and its level.
  marked(side, 4);
});

test('a speech bubble sets code apart without its marks', () => {
  const svg = drawBubble({ text: 'Here is `f n`.', ports: [] }, [], { x: 0, y: 0, w: 100, h: 100 }, PALETTES.light);
  assert.ok(!svg.includes('`'), svg);
  assert.equal(svg.split('<tspan').length - 1, 2, svg);
  const control = drawBubble({ text: '{control:Go now}', ports: [] }, [], { x: 0, y: 0, w: 100, h: 100 }, PALETTES.light);
  assert.match(control, /<rect class="control-outline"/);
  assert.doesNotMatch(control, /\{control:/);
});
