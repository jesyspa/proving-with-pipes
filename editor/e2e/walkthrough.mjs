import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const campaign = JSON.parse(await readFile(new URL('../../campaign/campaign.json', import.meta.url), 'utf8'));

// Exercise the real authored targets, including the ones created by a click.
export async function walkthrough(page, origin) {
  await page.goto(`${origin}/editor/`, { waitUntil: 'domcontentloaded' });
  const dialog = page.locator('#walkthrough');
  const step = id => dialog.locator(`[data-step="${id}"] .primary`);
  async function shown(id, holes = 1) {
    await step(id).waitFor();
    assert.equal(await step(id).evaluate(el => el === document.activeElement), true, id);
    assert.equal(await dialog.locator('svg > g > rect').count(), holes, id);
  }
  async function advance(id, holes) {
    await shown(id, holes);
    await page.keyboard.press('Enter');
  }
  async function open(chapterId, levelId) {
    const chapter = campaign.outline.findIndex(c => c.id === chapterId);
    assert.notEqual(chapter, -1, chapterId);
    const level = campaign.outline[chapter].levels.findIndex(l => l.id === levelId);
    assert.notEqual(level, -1, levelId);
    await page.evaluate(([c, i]) => window.__next.open(c, i), [chapter, level]);
    assert.equal(await dialog.evaluate(el => el.open), false);
    await page.keyboard.press('Escape');
  }
  const board = page.locator('#board');
  const node = async (kind) => page.evaluate(kind => window.__next.game.scene.nodes.find(n => n.node.kind === kind).id, kind);
  const block = id => board.locator(`.block[data-node="${id}"]`).first();
  async function clickHeader(id) {
    const face = board.locator(`.zone[data-node="${id}"] [data-move-face]`).first();
    const box = await face.boundingBox();
    await face.click({ position: { x: box.width / 4, y: box.height / 2 } });
  }
  async function clickPort(id, index) {
    const port = await page.evaluate(([id, index]) => window.__next.game.machine.nodes.find(n => n.id === id).ports[index].id, [id, index]);
    await board.locator(`[data-outlet="${id}|port:${port}"] [data-plug-hit]`).first().click();
  }

  await page.locator('#dialog-buttons .primary').click();
  const scene = page.locator('#scene[open]');
  await scene.waitFor();
  assert.equal(await dialog.evaluate(el => el.open), false);
  await scene.locator('[data-step="skip"]').click();
  await page.locator('#level-intro.shown').waitFor({ state: 'attached' });
  assert.equal(await dialog.evaluate(el => el.open), false);
  await page.keyboard.press('Escape');
  await shown('pipes', 2);
  await page.mouse.click(4, 4);
  await shown('pipes', 2);
  assert.ok(await dialog.evaluate(el => {
    const tags = [...document.querySelectorAll('#board [data-plug-hit]:not([fill="transparent"])')];
    return [...el.querySelectorAll('svg > g > rect')].every(ring => {
      const a = ring.getBoundingClientRect();
      return tags.some(tag => {
        const b = tag.getBoundingClientRect();
        return a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom;
      });
    });
  }), 'each Pipes spotlight contains a port tag');
  await page.keyboard.press('Enter');
  await advance('problems');
  await page.locator('#help-btn').click();
  await page.locator('#replay-tour').click();
  await shown('pipes', 2);
  await page.keyboard.press('Escape');
  await page.locator('#help-btn').click();
  await page.locator('[data-show-step="pipes"]').click();
  await advance('pipes', 2);
  await dialog.waitFor({ state: 'hidden' });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await open('Functions', 'pick_shape');
  await clickPort(await node('machine'), 1);
  await board.locator('[data-socket$="|result"] [data-plug-hit]').first().click();
  await page.locator('#outro-next').click();
  await page.locator('#level-intro.shown').waitFor({ state: 'attached' });
  assert.equal(await page.evaluate(() => window.__next.game.job.id), 'turn_shape');
  await page.keyboard.press('Escape');

  const turn = block(await node('const'));
  await turn.hover();
  assert.equal(await dialog.evaluate(el => el.open), false);
  await turn.click();
  await advance('selected', 2);
  await open('Functions', 'turn_twice');
  await advance('blocks');
  await advance('hotkeys');
  assert.ok(await page.locator('#palette .new-block').count());

  await open('Functions', 'apply');
  await clickPort(await node('machine'), 0);
  await advance('apply');
  await open('Functions', 'pick_color');
  await shown('count', 2);
  await page.keyboard.press('Escape');
  await open('Functions', 'zone_pipe');
  await page.locator('#help-btn').click();
  assert.equal(await page.locator('[data-show-step="blueprint"]').count(), 0);
  await page.keyboard.press('Escape');
  await clickHeader(await node('lambda'));
  await shown('blueprint');
  const card = dialog.locator('[data-step="blueprint"]');
  for (const [selector, family] of [['.control-ref', 'Inter'], ['code.lean-code', 'JetBrains Mono']]) {
    assert.ok(await card.locator(selector).evaluate((el, family) => {
      const own = getComputedStyle(el), parent = getComputedStyle(el.parentElement);
      return own.fontFamily.includes(family) && own.fontSize === parent.fontSize
        && own.fontWeight === parent.fontWeight && own.verticalAlign === 'baseline'
        && !el.matches('button, a, [role="button"], [tabindex]');
    }, family));
  }
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('button#blueprint').isVisible());

  await open('InductiveTypes', 'add_on_top');
  await advance('layers');
  const pair = block(await node('const'));
  const box = await pair.boundingBox();
  await pair.click({ position: { x: box.width / 2, y: box.height * .8 } });
  await advance('raise', 2);
  await dialog.waitFor({ state: 'hidden' });
}
