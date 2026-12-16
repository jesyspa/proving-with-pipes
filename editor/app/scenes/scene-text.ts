import { textW } from '../canvas/geometry.ts';
import { esc, MONO, SANS } from '../canvas/render.ts';
import { runs } from '../interact/dialog.ts';
import type { Palette } from '../canvas/theme.ts';

const SIZE = 15, LINE = 19, CONTROL_PAD = 5;
const n = (v: number) => +v.toFixed(1);
type Run = ReturnType<typeof runs>[number];
const width = (line: Run[]) => textW(line.map(r => r.text).join(''), SIZE)
  + line.filter(r => r.kind === 'control').length * 2 * CONTROL_PAD;

export function layoutSceneText(text: string, columns: number, pad: number) {
  // Keep the entire button label together, along with any abutting punctuation.
  const words: Run[][] = [[]];
  for (const run of runs(text.trim())) {
    if (run.kind === 'control') words.at(-1)!.push(run);
    else run.text.split(/\s+/).forEach((part, i) => {
      if (i) words.push([]);
      if (part) words.at(-1)!.push({ ...run, text: part });
    });
  }
  const lines: Run[][] = [];
  for (const word of words.filter(w => w.length)) {
    const last = lines.at(-1);
    if (last && width(last) + textW(' ', SIZE) + width(word) <= textW(' '.repeat(columns), SIZE) + .001) {
      last.push({ text: ' ', kind: 'text' }, ...word);
    } else lines.push([...word]);
  }
  return { lines, pad, w: Math.max(0, ...lines.map(width)) + 2 * pad, h: lines.length * LINE + 2 * pad };
}

export function drawSceneText({ lines, pad }: ReturnType<typeof layoutSceneText>, center: number, top: number, P: Palette) {
  return lines.map((line, i) => {
    const cy = top + pad + (i + .5) * LINE;
    const attrs = `y="${n(cy)}" text-anchor="middle" dominant-baseline="central" fill="${P.text}" font-size="${SIZE}" font-weight="700"`;
    const words = (runs: Run[]) => runs.map(({ kind, text }) => kind === 'code' ? `<tspan font-family="${MONO}">${esc(text)}</tspan>` : esc(text)).join('');
    if (!line.some(({ kind }) => kind === 'control')) return `<text x="${n(center)}" ${attrs} font-family="${SANS}">${words(line)}</text>`;
    // Static SVGs are also rasterized without HTML or live font measurement.
    let left = center - width(line) / 2;
    const segments: Run[][] = [];
    for (const run of line) {
      const last = segments.at(-1);
      if (run.kind !== 'control' && last && last[0].kind !== 'control') last.push(run);
      else segments.push([run]);
    }
    return segments.map(segment => {
      const control = segment[0].kind === 'control', w = width(segment);
      const box = control ? `<rect class="control-outline" x="${n(left)}" y="${n(cy - LINE / 2)}" width="${n(w)}" height="${LINE}" rx="4" fill="none" stroke="${P.muted}"/>` : '';
      const label = `<text x="${n(left + w / 2)}" ${attrs} font-family="${control ? 'Inter, sans-serif' : SANS}">${words(segment)}</text>`;
      left += w;
      return box + label;
    }).join('');
  }).join('');
}
