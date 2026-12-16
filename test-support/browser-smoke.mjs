import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuthorServer, listenOnLoopback } from '../author-server.mjs';
import { outlineOf } from '../campaign/schema.mjs';
import { launchChromium } from './chromium.mjs';
import { walkthrough } from '../editor/e2e/walkthrough.mjs';

// One empty board with a single input and output: only a wire is needed.
const level = { id: 'connect', title: 'Connect', kind: 'theorem', statement: '(p : True) : True',
  intro: 'One pipe joins the ports.', solution: 'p',
  allows: { constants: [], match: false, self: false, blueprint: false, build: false, lambda: false } };
const chapter = { id: 'smoke', title: 'Smoke', intro: 'A test board.', layers: false, levels: [level], scenes: [
  { id: 'intro', before: level.id, beats: [{ id: 'pipe', text: 'Follow the pipe.', board: { statement: level.statement, term: level.solution } }] },
] };
const feedbackText = 'Browser smoke feedback';

async function center(locator) {
  const box = await locator.boundingBox();
  assert.ok(box, `Port not visible: ${locator}`);
  return [box.x + box.width / 2, box.y + box.height / 2];
}

const fontSize = locator => locator.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .02, `${actual} ≈ ${expected}`);

async function textPreference(page) {
  const size = value => page.locator(`#text-size-choice button[value="${value}"]`);
  const pressed = value => page.locator('#text-size-choice button[aria-pressed="true"]').evaluate(el => el.value)
    .then(actual => assert.equal(actual, value));
  const heading = page.locator('#dialog-title');
  const secondary = page.locator('#text-size-choice .choice-label');
  await pressed('medium');
  assert.equal(await fontSize(size('medium')), 14);
  const [title, label] = await Promise.all([fontSize(heading), fontSize(secondary)]);
  await page.locator('#theme-choice button').last().focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await pressed('small');
  assert.equal(await fontSize(size('small')), 12);
  near(await fontSize(heading), title * 12 / 14);
  near(await fontSize(secondary), label * 12 / 14);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await pressed('large');
  assert.equal(await fontSize(size('large')), 16);
  near(await fontSize(heading), title * 16 / 14);
  near(await fontSize(secondary), label * 16 / 14);

  const normal = page.viewportSize();
  await page.setViewportSize({ width: 600, height: 450 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await pressed('large');
  assert.equal(await fontSize(size('large')), 16);
  const boxes = await page.locator('#text-size-choice button').evaluateAll(buttons => buttons.map(button => {
    const { width, height } = button.getBoundingClientRect();
    return { width, height };
  }));
  for (const box of boxes.slice(1)) {
    near(box.width, boxes[0].width);
    near(box.height, boxes[0].height);
  }
  const dialog = page.locator('#dialog');
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), 'the menu fits without horizontal scrolling');
  // Tab through the choices to check that the bottom row remains reachable in a short window.
  await size('medium').focus();
  await page.keyboard.press('Tab');
  assert.ok(await size('large').evaluate(el => {
    const r = el.getBoundingClientRect(), d = el.closest('dialog').getBoundingClientRect();
    return document.activeElement === el && r.top >= d.top && r.bottom <= d.bottom;
  }));
  await page.getByRole('button', { name: 'About', exact: true }).click();
  assert.equal(await fontSize(page.locator('#dialog-text p').first()), 16);
  assert.equal(await fontSize(page.locator('#dialog-buttons button').last()), 16);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await pressed('large');
  await page.setViewportSize(normal);
}

async function play(page, origin) {
  // Headless Chromium has no share picker. Exercise the page image fallback.
  await page.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = undefined; });
  await page.goto(`${origin}/editor/`, { waitUntil: 'domcontentloaded' });
  const button = name => page.getByRole('button', { name, exact: true });
  await page.locator('#privacy-dismiss').press('Enter');
  await textPreference(page);
  await button('Campaign').press('Enter');
  await button('Start').press('Enter');
  const scene = page.locator('#scene[open] .scene-board');
  const scale = () => scene.evaluate(svg => svg.getScreenCTM().a);
  const small = page.viewportSize();
  await scene.waitFor();
  near(await fontSize(page.locator('.scene-caption')), 19.2 * 16 / 14);
  assert.ok(await scale() < 1, 'a scene shrinks to fit a small frame');
  await page.setViewportSize({ width: 1800, height: 1100 });
  assert.ok(Math.abs(await scale() - 1) < 1e-6, 'a scene stays at 1 CSS px per unit in a large frame');
  await page.setViewportSize(small);
  const before = await scale();
  await page.locator('#scene [data-step="next"]').click();
  await page.locator('#level-intro.shown').waitFor({ state: 'attached' });
  assert.ok(Math.abs(await page.evaluate(() => window.__next.view.camera.scale) - before) < 1e-6,
    'the level keeps the scene scale on the same floor');
  await page.locator('html[data-solved="false"]').waitFor({ state: 'attached' });
  const board = page.locator('#board');
  const port = page.locator('#board [data-outlet*="|port:"] circle');
  const boardMetrics = async () => ({
    transform: await board.locator('[data-camera]').getAttribute('transform'),
    hitBox: await port.boundingBox(),
    label: await fontSize(board.locator('text').first()),
  });
  const metrics = await boardMetrics();
  await page.keyboard.press('Escape');
  await page.locator('#menu-btn').press('Enter');
  await button('Main menu').press('Enter');
  await button('Small').press('Space');
  await button('Continue').press('Enter');
  assert.equal(await fontSize(page.locator('#menu-btn')), 12);
  assert.deepEqual(await boardMetrics(), metrics, 'changing the UI text leaves the open board alone');
  const [from, to] = await Promise.all([
    center(page.locator('#board [data-outlet*="|port:"] circle')),
    center(page.locator('#board [data-socket$="|result"] circle')),
  ]);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to);
  await page.mouse.up();
  await page.locator('html[data-solved="true"]').waitFor({ state: 'attached' });

  await page.locator('#feedback-open').press('Enter');
  await page.locator('#feedback-canvas').waitFor();
  await page.locator('#feedback-text').fill(feedbackText);
  await page.locator('#feedback-send').press('Enter');
  await page.locator('#feedback-dialog').waitFor({ state: 'hidden' });
  // Restore the default for the other smoke fixtures.
  await page.evaluate(() => localStorage.removeItem('proving-with-pipes-next:text-size'));
}

async function author(page, origin) {
  await page.goto(`${origin}/author/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#checks [data-check="solution"].ok').waitFor();
}

const root = await mkdtemp(join(tmpdir(), 'proving-with-pipes-browser-'));
try {
  // Swap only campaign data; the real server serves the checkout's built assets.
  const campaign = join(root, 'campaign');
  await mkdir(campaign);
  await Promise.all([
    symlink(new URL('../editor', import.meta.url), join(root, 'editor')),
    writeFile(join(campaign, 'campaign.json'), JSON.stringify({
      title: chapter.title, chapters: ['smoke.json'], outline: [outlineOf(chapter)],
    })),
    writeFile(join(campaign, 'smoke.json'), JSON.stringify(chapter)),
  ]);
  const playtestDir = join(root, 'playtest');
  const server = createAuthorServer({ root, commentsDir: join(root, 'comments'), playtestDir });
  const origin = await listenOnLoopback(server, 0);
  try {
    const session = await launchChromium();
    try {
      const errors = [];
      const context = await session.browser.newContext({ viewport: { width: 800, height: 600 }, colorScheme: 'light' });
      context.setDefaultTimeout(5000);
      context.on('weberror', error => errors.push(error.error().message));
      context.on('console', message => {
        if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`);
      });
      const page = await context.newPage();
      await play(page, origin);
      await author(page, origin);
      const files = ['functions.json', 'products.json', 'sums.json', 'polymorphism.json'];
      // The generated outline carries each level's new palette marks.
      const main = JSON.parse(await readFile(new URL('../campaign/campaign.json', import.meta.url), 'utf8'));
      const chapters = await Promise.all(files.map(async file => {
        await writeFile(join(campaign, file), await readFile(new URL(`../campaign/${file}`, import.meta.url), 'utf8'));
        return main.outline[main.chapters.indexOf(file)];
      }));
      await writeFile(join(campaign, 'campaign.json'), JSON.stringify({ title: chapter.title, chapters: files, outline: chapters }));
      await walkthrough(page, origin);
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error(error); // Keep the failure if Chromium also exceeds its CPU limit.
      throw error;
    } finally {
      await session.close();
    }
    const records = (await readFile(join(playtestDir, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    const feedback = records.find(record => record.type === 'feedback');
    assert.equal(feedback?.text, feedbackText);
    assert.equal(feedback.editor, 'next');
    assert.deepEqual(feedback.level, { chapterId: chapter.id, levelId: level.id });
    assert.ok((await readFile(join(playtestDir, feedback.screenshotFile))).length > 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log('browser smoke: editor, feedback and author passed');
