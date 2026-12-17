import assert from 'node:assert/strict';
import test from 'node:test';
import { readChapter } from '../../../campaign/read.mjs';
import { anchorSvg } from '../../board-svg.ts';
import { Shift } from '../../level.ts';
import { PALETTES } from '../canvas/theme.ts';
import { K, tagLabel, tagTextW } from '../canvas/geometry.ts';
import { renderScene } from '../canvas/render.ts';
import { buildScene } from '../canvas/scene.ts';
import { zoneLabels } from '../../../campaign/container-implementations.mjs';
import { shiftFixtures } from '../game-fixture.ts';
import { boardGeometry, drawBoard, sceneLayout, stageBoard } from './draw.ts';
import { placeCallout, resolveSubject } from './subject.ts';
import { layoutSceneText } from './scene-text.ts';

const shift = new Shift(readChapter('fixtures/scenes.json'));
const flat = new Shift({ ...shift.chapter, layers: false });
const statement = '(n : Nat) : Nat';
const apply = 'Nat.succ n';
const blueprint = 'let f := fun x => Nat.succ x; f n';
const draw = (board: Parameters<typeof drawBoard>[2], at?: string) => drawBoard(flat, 0, board, PALETTES.light, { subject: at ? { at } : undefined });

// The pointed tag says one value has a pipe on both sides of the border.
test('only a plain zone\'s border tags point through; all other port tags are one-way', () => {
  // The sorted corner counts of the tags on the ports of each `kind` of part.
  const corners = (kind: string, statement: string, term: string) => {
    const { machine } = flat.sceneBoard(0, { statement, term });
    const ids = machine.nodes.filter(n => n.kind === kind).map(n => n.id);
    return [...draw({ statement, term }).markup.matchAll(/<g data-(?:outlet|socket)="([^"|]+)\|[^"]*" class="plug"[^>]*>([\s\S]*?)<\/g>/g)]
      .filter(([, id]) => ids.includes(id))
      .flatMap(([, , body]) => [...body.matchAll(/<path data-plug-hit="" d="([^"]+)"/g)].map(([, d]) => points(d).length))
      .filter(n => n >= 4).sort();
  };
  assert.deepEqual(corners('lambda', statement, '(fun x => Nat.succ x) n'), [5, 5]);
  assert.deepEqual(corners('lambda', statement, blueprint), [4, 4]);
  assert.deepEqual(corners('machine', statement, blueprint), [4, 4]);
  assert.deepEqual(corners('pi', '(α : Type) : Prop', '(x : α) → x = x'), [4, 4]);
  assert.deepEqual(corners('arm', statement, 'match n with\n  | Nat.zero => Nat.zero\n  | Nat.succ k => k'), [4, 4, 4]);
});

test('a zone subject lights one whole zone, plain or blueprint', () => {
  for (const term of ['(fun x => Nat.succ x) n', blueprint]) {
    const { markup } = draw({ statement, term }, 'zone:x');
    const lit = [...markup.matchAll(/data-(node|outlet|socket|wire)="([^"]*)" class="([^"]*)"/g)]
      .filter(([, , , classes]) => classes.includes('scene-halo'));
    // A blueprint draws its sheet and its frame as two parts of one node.
    assert.equal([...new Set(lit.map(([, kind, id]) => `${kind}:${id}`))].length, 1, term);
    assert.ok(lit.some(([, , , classes]) => /\blambda\b/.test(classes)), term);
  }
});

const capturedColor = {
  statement: '(c : Color) (s t : Shape) : Image',
  term: 'Image.stack ((fun x => Image.stack (Image.paint c x) (Image.paint c (Shape.turn x))) s) (Image.paint c t)',
};

test('a floor input feeding only a plain zone drops straight into its top port', () => {
  const [pictures] = shiftFixtures('fixtures/pictures.json');
  const { scene, root } = boardGeometry(pictures, 0, capturedColor);
  const intoZone = scene.wires.find(({ wire }) => wire.from.node === root.id && wire.to.port.kind === 'gap');
  assert.ok(intoZone);
  assert.equal(intoZone.path.length, 2);
  assert.equal(intoZone.path[0].x, intoZone.path[1].x);
});

test('an opening docks a direct-delivery input over the result without sliding its dot', () => {
  const { scene, root } = boardGeometry(flat, 0, { statement: '(ignored n : Nat) : Nat', term: 'n' });
  const [delivery] = scene.wires;
  assert.equal(delivery.wire.from.node, root.id);
  assert.equal(delivery.wire.to.node, root.id);
  assert.ok(delivery.path.every(p => Math.abs(p.x - delivery.to.x) < 1e-6));
});

test('adjacent input tags can line up with both sockets without touching each other', () => {
  const [pictures] = shiftFixtures('fixtures/pictures.json');
  const { scene, root } = boardGeometry(pictures, 0, { statement: '(c : Color) (s : Shape) : Image', term: 'Image.paint c s' });
  const wires = scene.wires.filter(({ wire }) => wire.from.node === root.id);
  assert.equal(wires.length, 2);
  assert.ok(wires.every(w => w.path.every(p => Math.abs(p.x - w.to.x) < 1e-6)));
  const [a, b] = root.plugs.filter(q => q.outlet?.kind === 'port').map(q => q.pill!).sort((p, q) => p.x - q.x);
  assert.ok(a.x + a.w + 2 < b.x);
});

test('a tall scene fits the extra result room when an example appears', () => {
  const board = { statement, term: Array.from({ length: 5 }).reduce<string>(term => `Nat.succ (${term})`, 'n'), values: { n: '3' } };
  const { scene, root, frame } = boardGeometry(flat, 0, board);
  const out = scene.wires.find(w => w.wire.to.node === root.id && w.wire.to.port.kind === 'result')!;
  assert.ok(draw(board).markup.includes(`data-value="${out.wire.id}"`));
  const layout = sceneLayout(flat, 0, [
    { id: 'plain', text: '', board: { ...board, values: undefined } },
    { id: 'example', text: '', board },
  ]);
  const [plain, example] = layout.beats;
  assert.ok(plain && example);
  assert.ok(plain.floor.h < example.floor.h);
  assert.ok(fits(frame, example.viewBox));
});

test('routing an off-column inlet keeps the rendered dock fixed across zooms', () => {
  const { scene, root, machine, result } = boardGeometry(flat, 0, { statement, term: apply }, { route: false });
  const part = scene.nodes.find(v => v.id !== root.id)!;
  scene.ctx.p.boxes[part.id].x += 5;
  const idle = buildScene(scene.ctx, []), routed = buildScene(scene.ctx, machine.wires);
  const option = { P: PALETTES.light, selected: null, core: result.core, canResize: () => false } as const;
  const dots = (s: typeof scene, scale: number) => [...renderScene(s, scale, option).matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="4"/g)]
    .map(([, x, y]) => [x, y]);
  const home = dots(idle, 1);
  assert.ok(home.length > 0);
  for (const scale of [0.35, 0.75, 1, 2]) assert.deepEqual(dots(routed, scale), home);
});

test('highlighted branches and their port share one glow behind the board marks', () => {
  const { markup } = draw({ statement, term: 'Nat.add n (Nat.succ n)' }, 'n');
  assert.deepEqual(haloKinds(markup), ['outlet', 'wire', 'wire']);
  const halos = [...markup.matchAll(/filter="url\(#scene-subject-halo\)"/g)];
  assert.equal(halos.length, 1);
  const layer = markup.slice(markup.indexOf('data-halo-layer'), markup.indexOf('<g data-wire='));
  assert.match(layer, /pointer-events="none"/);
  assert.match(layer, /stroke="black"/);
  assert.match(layer, /class="plug"/);
  assert.doesNotMatch(layer, /data-(?:wire|outlet|socket)=/);
  assert.equal((markup.match(/<feGaussianBlur\b/g) ?? []).length, 1);
});

test('a scene shows indexed rows with their items drawn as values', () => {
  const [chapter] = shiftFixtures('indexed_data.json');
  const board = chapter.chapter.scenes!.find(s => s.id === 'vec')!.beats.find(b => b.board)!.board!;
  const { scene, root } = boardGeometry(chapter, 0, board);
  const output = scene.wires.find(w => w.wire.to.node === root.id && w.wire.to.port.kind === 'result')!;
  const { markup } = drawBoard(chapter, 0, board, PALETTES.light);
  const badge = markup.split(`data-value="${output.wire.id}"`)[1];
  assert.ok(badge);
  const row = badge.split('<g data-value=')[0];
  assert.equal((row.match(/role="img"/g) ?? []).length, 1);
  assert.match(row, /<polygon\b/);
  assert.match(row, /<rect x="2" y="2"/);
  assert.deepEqual([...row.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(([, t]) => t.trim()), ['[', ',', ']']);
});

test('a scene shows the name of the earlier proof job it refers to', () => {
  const [chapter] = shiftFixtures('induction_on_numbers.json');
  const beat = chapter.chapter.scenes!.find(s => s.id === 'self_proof')!.beats.find(b => b.id === 'b1')!;
  const i = chapter.anchor('succ_add');
  const { scene } = boardGeometry(chapter, i, beat.board!);
  const congruence = scene.nodes.find(p => p.node.kind === 'const' && p.node.name === chapter.blockName(i, 'succ_congr'))!;
  const { markup } = drawBoard(chapter, i, beat.board!, PALETTES.light);
  assert.match(markup.split(`data-node="${congruence.id}"`)[1].split('</g>')[0], /<text\b/);
});

test('a scene after the last job names a zone as that job\'s board does', () => {
  const zones = new Shift(readChapter('fixtures/zones.json'));
  const last = zones.length - 1;
  const board = { statement: '(xs : List Nat) : List Nat', term: 'list_map _ _ (fun x => Nat.succ x) xs' };
  const title = (i: number) => boardGeometry(zones, i, board).scene.nodes.find(p => p.node.kind === 'const' && p.node.name === 'list_map')?.title;
  assert.ok(zoneLabels(zones.zones[last]).has('list_map'));
  assert.equal(title(zones.length), title(last));
});

test('an open case shows its specialized proof goal before its result is wired', () => {
  const board = { statement: '(n : Nat) : n = n', term: 'match n with\n| Nat.zero => _\n| Nat.succ k => _' };
  const { scene } = boardGeometry(flat, 0, board);
  const tags = scene.nodes.filter(v => v.kind === 'arm').map(v => ({ id: v.id, ...v.plugs.find(q => q.tag?.result)! }));
  assert.equal(tags.length, 2);
  assert.ok(tags.every(q => q.missing && !q.wired && q.type && !q.type.includes('?')));
  const { markup } = draw(board);
  const visible = tags.map(q => markup.split(`data-socket="${q.id}|result"`)[1].split('</g>')[0].match(/<text\b[^>]*>([^<]+)<\/text>/)?.[1]);
  assert.ok(visible.every(Boolean));
  assert.notEqual(visible[0], visible[1]);
});

test('a short output drop shows its example without moving the pipe or covering the plugs', () => {
  const board = { statement: '(n : Nat) : Nat × Nat', term: 'Prod.mk n (Nat.succ n)', values: { n: '4' } };
  const { scene, root } = boardGeometry(flat, 0, board);
  const wire = scene.wires.find(w => w.wire.to.node === root.id && w.wire.to.port.kind === 'result')!;
  const { markup } = draw(board), bare = draw({ ...board, values: undefined }).markup;
  const pipe = (svg: string) => svg.split(`data-wire="${wire.wire.id}"`)[1].split('</g>')[0];
  assert.equal(pipe(markup), pipe(bare));
  const badge = markup.split(`data-value="${wire.wire.id}"`)[1];
  assert.ok(badge);
  const [, y, h] = badge.match(/<rect[^>]* y="([\d.]+)"[^>]* height="([\d.]+)"/)!.map(Number);
  const [a, b] = [wire.path[0], wire.path.at(-1)!];
  const clearance = K.DOT_OUT + K.PLUG_R;
  assert.equal(a.x, b.x);
  assert.ok(y > a.y + clearance && y + h < b.y - clearance);
});

test('a halo on what feeds a Match leaves the Match and its arms without a halo', () => {
  const board = { statement, term: 'match n with\n  | Nat.zero => Nat.zero\n  | Nat.succ k => Nat.succ k' };
  const { markup } = draw(board, 'n');
  assert.match(markup, /data-wire="[^"]*" class="[^"]*scene-halo/);
  assert.doesNotMatch(markup, /class="part (match|zone)[^"]*scene-halo/);
});

const points = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [+x, +y]);
const haloKinds = (markup: string) => [...markup.matchAll(/data-(node|outlet|socket|wire)="[^"]*" class="([^"]*)"/g)]
  .filter(([, , classes]) => classes.includes('scene-halo')).map(([, kind]) => kind).sort();

test('a subject lights only the port and its own outgoing pipes, or the named blocks', () => {
  const subject = (at: string, term = apply, callout?: string) =>
    drawBoard(flat, 0, { statement, term }, PALETTES.light, { subject: { at, callout } });
  assert.deepEqual(haloKinds(subject('n').markup), ['outlet', 'wire']);
  assert.deepEqual(haloKinds(subject('output').markup), ['socket']);
  assert.deepEqual(haloKinds(subject('k', 'match n with\n| Nat.zero => Nat.zero\n| Nat.succ k => Nat.succ k').markup), ['outlet', 'wire']);
  assert.deepEqual(haloKinds(subject('zone:x', '(fun x => Nat.succ x) n').markup), ['node']);
  assert.deepEqual(haloKinds(subject('Nat.succ', 'Nat.succ (Nat.succ n)').markup), ['node', 'node']);
  assert.throws(() => subject('Nat.succ', 'Nat.succ (Nat.succ n)', 'Adds one'), /subject\.at/);
  assert.throws(() => subject('missing'), /subject\.at/);
  assert.throws(() => subject('n', '(fun n => Nat.succ n) n'), /subject\.at/);
});

test('a zone entry subject targets the wall crossing and lights only the branches that enter', () => {
  const [pictures] = shiftFixtures('fixtures/pictures.json');
  const board = { ...capturedColor, values: { c: 'Color.red', s: 'Shape.arrow', t: 'Shape.triangle' } };
  const { machine, scene, frame } = boardGeometry(pictures, 0, board);
  const zone = scene.nodes.find(p => p.kind === 'lambda')!;
  const drawEntry = (at: string, callout?: string) => drawBoard(pictures, 0, board, PALETTES.light, { subject: { at, callout } });
  const { targets } = resolveSubject({ at: 'c@zone:x' }, machine, scene, frame, name => name)!;
  const { x, y } = targets[0].contact!.at;
  assert.equal(x, zone.x);
  const { markup } = drawEntry('c@zone:x');
  const inked = [...markup.matchAll(/data-wire="([^"]*)" class="[^"]*scene-halo/g)].map(([, id]) => id);
  assert.deepEqual(haloKinds(markup), ['wire', 'wire']);
  const lit = scene.wires.filter(w => inked.includes(w.wire.id));
  assert.ok(lit.every(w => scene.byId.get(w.wire.to.node)?.holder === zone.id));
  assert.ok(lit.some(({ path }) => path.slice(1).some((b, i) => {
    const a = path[i];
    return a.y === b.y && a.y === y && (a.x < zone.x) !== (b.x < zone.x);
  })));
  // Pressed against the board's edge, the crossing has no room for a card off the zone's wall.
  assert.throws(() => drawEntry('c@zone:x', 'This color'), /no clear placement/);
  for (const at of ['missing@zone:x', 'c@zone:missing', 't@zone:x']) assert.throws(() => drawEntry(at), /subject\.at/);
  assert.throws(() => drawBoard(flat, 0, { statement, term: '(fun x => (fun x => Nat.succ n) x) n' }, PALETTES.light,
    { subject: { at: 'n@zone:x' } }), /subject\.at/);
});

test('a callout can bend once to avoid a pipe but refuses a boxed-in target', () => {
  const box = { x: 0, y: 0, w: 60, h: 20 }, frame = { x: -250, y: -250, w: 500, h: 500 };
  const target = { kind: 'socket' as const, id: 'target', box, sides: ['top' as const] };
  const pipe = { x: -2, y: -120, w: 5, h: 80 };
  const route = placeCallout('A longer callout', target, [pipe], frame)!;
  assert.ok(route);
  assert.equal(route.path.length, 3);
  assert.equal(route.path.at(-1)!.y, box.y);
  const hits = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.min(a.x, b.x) <= pipe.x + pipe.w && Math.max(a.x, b.x) >= pipe.x
    && Math.min(a.y, b.y) <= pipe.y + pipe.h && Math.max(a.y, b.y) >= pipe.y;
  assert.ok(route.path.slice(1).every((p, i) => !hits(route.path[i], p)));
  assert.equal(placeCallout('No route', target, [{ x: -1, y: -15, w: 62, h: 14 }], frame), undefined);
});

test('a callout meets a card side away from its corners when corner placements are blocked', () => {
  const target = { kind: 'node' as const, id: 'target', box: { x: 0, y: 0, w: 40, h: 30 }, sides: ['top' as const] };
  const frame = { x: -500, y: -500, w: 1000, h: 1000 };
  const obstacles = [{ x: 77, y: -88, w: 90, h: 45 }, { x: -40, y: -60, w: 90, h: 17 },
    { x: -91, y: -96, w: 30, h: 53 }];
  const text = 'alpha beta gamma delta epsilon zeta';
  const route = placeCallout(text, target, obstacles, frame);
  assert.ok(route);
  assert.deepEqual(route.layout, layoutSceneText(text, 23, 10));
  assert.equal(route.path.length, 3);
  const [tail, elbow, tip] = route.path;
  assert.equal(tail.x, route.box.x + route.box.w);
  assert.ok(tail.y > route.box.y && tail.y < route.box.y + route.box.h);
  assert.notEqual(tail.y, route.box.y + route.box.h / 2);
  assert.equal(tail.y, elbow.y);
  assert.equal(elbow.x, tip.x);
  assert.equal(tip.y, target.box.y);
});

test('a callout wraps narrower when full-width placements are blocked', () => {
  const target = { kind: 'node' as const, id: 'target', box: { x: 0, y: 0, w: 40, h: 30 }, sides: ['top' as const] };
  const frame = { x: -500, y: -500, w: 1000, h: 1000 };
  const obstacles = [{ x: 148, y: -132, w: 98, h: 57 }, { x: -84, y: -172, w: 70, h: 81 },
    { x: -119, y: -48, w: 38, h: 85 }, { x: 79, y: -20, w: 106, h: 89 }];
  const text = 'alpha beta gamma delta epsilon zeta';
  const route = placeCallout(text, target, obstacles, frame);
  assert.ok(route);
  const full = layoutSceneText(text, 23, 10);
  assert.ok(route.layout.w < full.w);
  assert.ok(route.layout.lines.length > full.lines.length);
  assert.equal(route.path.at(-1)!.y, target.box.y);
});

test('standalone pictures keep the stage board, examples and each beat’s own subject', () => {
  const file = 'fixtures/scenes.json';
  const board = { statement, term: apply, values: { n: '2' } };
  const subject = { at: 'n', callout: '`n` — {control:Open < menu}' };
  const scene = { id: 'picture', title: 'Picture', before: 'end', beats: [
    { id: 'lead', text: 'No board yet.' }, { id: 'first', text: 'Board.', board },
    { id: 'kept', text: 'Same board.', subject }, { id: 'quiet', text: 'Same board.' },
  ] };
  const chapter = { ...readChapter(file), layers: false, scenes: [scene] };
  const shift = new Shift(chapter), i = shift.anchor(scene.before);
  const layout = sceneLayout(shift, i, scene.beats);
  const picture = (beat: string) => anchorSvg({ campaign: 'main', file, scene: scene.id, beat }, chapter);
  const [lead, first, kept, quiet] = layout.beats;
  assert.equal(lead, undefined);
  assert.equal(picture('lead'), null);
  assert.ok(first && kept && quiet);
  assert.ok(kept.calloutBox && fits(kept.calloutBox, kept.viewBox));
  assert.equal(first.viewBox, kept.viewBox);
  assert.equal(quiet.viewBox, kept.viewBox);
  const drawing = drawBoard(shift, i, kept.board, PALETTES.light, { subject });
  const svg = picture('kept')!;
  assert.ok(svg.includes(drawing.markup));
  assert.ok(svg.includes(drawing.callout));
  assert.match(drawing.callout, /<tspan font-family="[^"]*JetBrains Mono/);
  assert.match(drawing.callout, /<rect class="control-outline"/);
  assert.doesNotMatch(drawing.callout, /\{control:/);
  assert.equal(svg.match(/viewBox="([^"]*)"/)![1], kept.viewBox);
  assert.deepEqual(haloKinds(svg), ['outlet', 'wire']);
  const plain = drawBoard(shift, i, quiet.board, PALETTES.light);
  assert.match(plain.markup, /data-value=/);
  for (const id of ['first', 'quiet']) {
    const svg = picture(id)!;
    assert.ok(svg.includes(plain.markup));
    assert.equal(svg.match(/viewBox="([^"]*)"/)![1], quiet.viewBox);
    assert.deepEqual(haloKinds(svg), []);
    assert.doesNotMatch(svg, /class="scene-callout"/);
  }
});

test('a scene reserves enough space for long worked-example type tags', () => {
  const [types] = shiftFixtures('type_operators.json');
  const scene = types.chapter.scenes!.find(s => s.id === 'type_blocks')!;
  const i = types.anchor(scene.before), board = scene.beats[0].board!;
  const { scene: view } = boardGeometry(types, i, board);
  const pair = view.nodes.find(n => n.node.kind === 'const' && n.node.name === 'Prod.mk')!;
  const long = pair.plugs.filter(q => q.pill && q.text && tagTextW(q.text) > K.TAG_LABEL_CHARS * tagTextW('m'));
  assert.ok(long.length >= 2);
  for (const q of long) assert.ok(tagLabel(q.pill!, !!q.boxed).w + 1e-6 >= tagTextW(q.text!) + K.TAG_PAD);
});

test('a converted zone and a Match shown before and after the type layer keep their screen positions', () => {
  const cases = [
    ['functions.json', 'blueprint', 'lambda'],
    ['polymorphism.json', 'one_function', 'match'],
  ] as const;
  for (const [file, id, kind] of cases) {
    const [shift] = shiftFixtures(file);
    const scene = shift.chapter.scenes!.find(s => s.id === id)!;
    const i = shift.anchor(scene.before), layout = sceneLayout(shift, i, scene.beats);
    const poses = layout.beats.flatMap(beat => {
      if (!beat) return [];
      const { scene, root } = boardGeometry(shift, i, beat.board, { route: false });
      const part = scene.nodes.find(p => p.holder === root.id && p.kind === kind)!;
      const [x, y, w, h] = beat.viewBox.split(' ').map(Number);
      return [[+(part.x - x).toFixed(1), +(part.y - y).toFixed(1), part.w, part.h, w, h]];
    });
    assert.ok(poses.length > 1, id);
    for (const pose of poses.slice(1)) assert.deepEqual(pose, poses[0], id);
  }
});

const lit = (animation: string) => [...animation.matchAll(/<g class="scene-lit"[^>]*style="--delay:([\d.]+)s[^>]*>(.*?)<\/g>/g)];
const steps = (animation: string) => lit(animation)
  .flatMap(([, delay, paths]) => [...paths.matchAll(/ d="([^"]*)"/g)].map(([, d]) => ({ d, delay: +delay })));
// The step that ends lowest is the one that reaches the output.
const delivery = (run: ReturnType<typeof steps>) => run.reduce((a, b) => points(b.d).at(-1)![1] > points(a.d).at(-1)![1] ? b : a);

test('changing input captions leaves their wire columns in place', () => {
  const start = (type: string) => {
    const drawing = draw({ statement: `(x : ${type}) (f : ${type} → ${type}) : ${type}`, term: 'f x', play: 'run' });
    const run = steps(drawing.animation), out = delivery(run);
    const [, , w] = drawing.viewBox.split(' ').map(Number);
    return { w, columns: run.filter(c => c !== out).map(c => points(c.d)[0][0]).sort((a, b) => a - b) };
  };
  const short = start('Nat');
  assert.equal(short.columns.length, 2);
  assert.deepEqual(start('List Nat'), short);
});

test('deliver lights its wire and run lights a block’s output after what feeds it', () => {
  const delivered = draw({ statement, term: 'n', play: 'deliver' });
  assert.equal(steps(delivered.animation).length, 1);
  assert.ok(delivered.markup.includes(`<path d="${steps(delivered.animation)[0].d}"`), 'the step follows a drawn wire');
  // A scene points with halos and callouts and draws no frame around a
  // port or block, because a frame tells the player nothing they can read.
  assert.doesNotMatch(delivered.markup.slice(delivered.markup.indexOf('data-outlet=')) + delivered.animation, /<rect[^>]*fill="none"/);

  const run = steps(draw({ statement, term: apply, play: 'run' }).animation);
  const out = delivery(run), input = run.find(c => c !== out)!;
  assert.equal(run.length, 2);
  assert.ok(input.delay < out.delay);
  assert.ok(points(input.d).at(-1)![1] < points(out.d)[0][1]);
});

test('wires that light in the same step fade as one, so a shared trunk stays even', () => {
  const { animation } = draw({ statement: '(n : Nat) : Nat', term: 'Nat.add n n', play: 'run' });
  assert.equal(steps(animation).length, 3);
  assert.equal(lit(animation).length, 2);
});

test('a run goes past a blueprint, not through it', () => {
  // Into the Build from the blueprint and from n, and from the Build out.
  assert.equal(steps(draw({ statement, term: blueprint, play: 'run' }).animation).length, 3);
});

test('a run through a Match goes by the arm the example takes, Self before the output', () => {
  const nats = { statement: '(n : Nat) : Nat', term: 'match n with\n  | Nat.zero => Nat.zero\n  | Nat.succ k => Nat.succ k' };
  const run = steps(draw({ ...nats, play: 'run', values: { n: '3' } }).animation);
  // Into the Match, into +1, out of it, out of the Match: nothing in the 0 arm.
  assert.equal(run.length, 4);
  assert.equal(steps(draw({ ...nats, play: 'run' }).animation).length, 5);
  const delays = run.map((c) => c.delay).sort((a, b) => a - b);
  assert.equal(new Set(delays).size, 4);
  assert.equal(delivery(run).delay, delays[3]);
});

test('seal closes the λ zone into a block at its output and takes the wires inside along', () => {
  const { markup, animation } = draw({ statement, term: blueprint, play: 'seal' });
  const [x, y, w, h] = animation.match(/data-sealed="([^"]*)"/)![1].split(' ').map(Number);
  // The λ zone's own wire starts beside the block, level with its middle.
  const starts = [...markup.matchAll(/data-wire="[^"]*" class="([^"]*)"[^>]*>[\s\S]*?<path d="([^"]*)"/g)]
    .map(([, classes, d]) => ({ folded: classes.includes('scene-fold'), from: points(d)[0] }));
  assert.equal(starts.filter((s) => s.folded).length, 2);
  assert.ok(starts.some((s) => !s.folded && s.from[0] >= x + w && Math.abs(s.from[1] - y - h / 2) < 1));
});

test('a sealed zone takes the values inside it along', () => {
  const [pictures] = shiftFixtures('fixtures/pictures.json');
  const { animation } = drawBoard(pictures, 0, { statement: '(s : Shape) : Image', term: 'let f := fun x => Image.paint Color.blue x; f s', play: 'seal', values: { s: 'Shape.arrow' } }, PALETTES.light);
  const box = /<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/;
  const [zx, zy, zw, zh] = animation.slice(animation.indexOf('data-sealed')).match(box)!.slice(1).map(Number);
  const values = animation.split('data-value=').slice(1).map((v) => v.match(box)!.slice(1).map(Number));
  assert.ok(values.length > 0);
  for (const [x, y, w, h] of values) assert.ok(x + w < zx || x > zx + zw || y + h < zy || y > zy + zh);
});

// A board that holds a blueprint is never run, but its results stand on the
// pipes outside the blueprint from the start, so that they can be compared.
test('a still board shows its values at once, none of them in a blueprint', () => {
  const [pictures] = shiftFixtures('fixtures/pictures.json');
  const { markup, animation } = drawBoard(pictures, 0, { statement: '(s : Shape) : Image', term: 'let f := fun x => Image.paint Color.blue x; f s', values: { s: 'Shape.arrow' } }, PALETTES.light);
  assert.equal(animation, '');
  assert.doesNotMatch(markup, /scene-value/);
  const values = [...markup.matchAll(/data-value="([^"]*)"/g)].map(([, wire]) => wire);
  // The shape into the Build and the image out of it.
  assert.equal(values.length, 2);
  const shift = pictures, { machine } = shift.sceneBoard(0, { statement: '(s : Shape) : Image', term: 'let f := fun x => Image.paint Color.blue x; f s' });
  const zone = machine.nodes.find((n) => n.kind === 'lambda')!.id;
  const inside = new Set(machine.nodes.filter((n) => 'zone' in n && n.zone === zone).map((n) => n.id));
  assert.ok(machine.wires.filter((w) => values.includes(w.id)).every((w) => !inside.has(w.to.node) && w.to.node !== zone));
});

test('a beat without a board keeps the one before it on the stage, standing still', () => {
  const beats = [{}, { board: { statement: '(n : Nat) : Nat', term: 'n', play: 'run' as const } }, {}];
  assert.equal(stageBoard(beats, 0), undefined);
  assert.ok(stageBoard(beats, 0, true));
  assert.equal(stageBoard(beats, 1), beats[1].board);
  assert.deepEqual(stageBoard(beats, 2), { statement: '(n : Nat) : Nat', term: 'n' });
});

test('standalone scene pictures show the callout and layers without playing the beat', () => {
  const subject = { at: 'n', callout: 'Input' };
  const board = { statement: '(n : Nat) : Nat', term: 'n' };
  const pictureScene = { id: 'picture', title: 'Picture', before: 'end', introduces: 'picture',
    beats: [{ id: 'full', text: 'Board.', board: { ...board, play: 'deliver' as const, values: { n: '2' } }, subject }],
    short: [{ id: 'setup', text: 'Board.', board: { ...board, upper: true } }, { id: 'kept', text: 'Same board.', subject }] };
  const file = 'fixtures/scenes.json';
  const chapter = { ...readChapter(file), scenes: [pictureScene] };
  const picture = (beat: string) => anchorSvg({ campaign: 'main', file, scene: pictureScene.id, beat }, chapter)!;
  const floor = picture('full'), upper = picture('kept');
  const blocks = (svg: string) => [...svg.matchAll(/data-node=/g)].length;
  assert.ok(blocks(floor) > 0 && blocks(upper) > blocks(floor));
  assert.doesNotMatch(upper, /class="context"/);
  assert.match(floor, /data-value=/);
  for (const svg of [floor, upper]) {
    const callout = svg.slice(svg.indexOf('class="scene-callout"'));
    const [x, y, w, h] = callout.match(/<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/)!.slice(1).map(Number);
    assert.ok(fits({ x, y, w, h }, svg.match(/viewBox="([^"]*)"/)![1]));
    assert.doesNotMatch(svg, /scene-fold|class="scene-lit"/);
  }
});

// The formatted SVG rounds coordinates to a tenth of a unit.
const fits = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }, viewBox: string) => {
  const [vx, vy, vw, vh] = viewBox.split(' ').map(Number);
  return vx <= x + .1 && vy <= y + .1 && vx + vw >= x + w - .1 && vy + vh >= y + h - .1;
};

test('a matching level has room for its extra layers and controls before the cut', () => {
  const shift = new Shift(readChapter('fixtures/scenes.json'));
  const scene = shift.chapter.scenes!.find(s => s.id === 'workshop')!;
  const i = shift.anchor(scene.before);
  const plain = sceneLayout(shift, i, scene.beats);
  const last = plain.beats.at(-1)!;
  // Changing the parts must not jump the floor or zoom the camera between beats.
  const pose = ({ floor, viewBox }: typeof last) => {
    const [x, y, w, h] = viewBox.split(' ').map(Number);
    return [+(floor.x - x).toFixed(1), +(floor.y - y).toFixed(1), w, h];
  };
  for (const beat of plain.beats) {
    assert.ok(beat && fits(beat.frame, beat.viewBox));
    assert.deepEqual(pose(beat), pose(last));
  }
  const floor = { ...last.floor, y: last.floor.y + 200 };
  const bounds = { ...floor, y: floor.y - 400, h: floor.h + 400 };
  const insets = { left: 80, top: 90, right: 40, bottom: 60 };
  const landingBounds = { ...bounds, y: bounds.y - (floor.y - last.floor.y) };
  assert.ok(!fits(landingBounds, last.viewBox));
  const matched = sceneLayout(shift, i, scene.beats, false, { floor, bounds, insets });
  assert.ok(fits(landingBounds, matched.beats.at(-1)!.viewBox));
  assert.deepEqual(matched.insets, insets);
  const different = sceneLayout(shift, i, scene.beats, false, { floor: { ...floor, h: floor.h + 20 }, bounds, insets });
  assert.deepEqual(different, plain);
});
