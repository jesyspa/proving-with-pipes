// @ts-check
// Player prose: paragraphs, `board names`, {control:button labels}, and
// highlighted ```lean blocks. Board layers use the editor's own words.

/** @typedef {{ level: string, levels: string, name: (level: number) => string }} BoardWords */

/** @param {unknown} s */
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const keywords = new Set(['def', 'theorem', 'fun', 'match', 'nomatch', 'with', 'let', 'in', 'if', 'then', 'else', 'where', 'inductive', 'structure', 'namespace', 'end', 'sorry']);
const sorts = new Set(['Prop', 'Type', 'Sort']);
const operators = /^[→←↔∀∃¬∧∨λ:=|+*≤<]$/u;

/** @param {string} source */
export function leanHTML(source) {
  return source.split(/(--[^\n]*|[\p{L}_][\p{L}\p{N}_'.]*|\d+|=>|[→←↔∀∃¬∧∨λ:=|+*≤<])/u).map((token, i) => {
    const kind = i % 2 && (keywords.has(token) ? 'keyword' : sorts.has(token) ? 'sort'
      : token.startsWith('--') ? 'comment' : token === '=>' || operators.test(token) ? 'operator'
      : /^\d+$/.test(token) ? 'number' : token.includes('.') ? 'name' : '');
    return kind ? `<span class="lean-${kind}">${esc(token)}</span>` : esc(token);
  }).join('');
}

// Inline Lean reads as part of its sentence, so it is not colored, and a short
// expression stays on one line.
const SHORT = 24;

/** Quote an exact name supplied by the board, not by authored prose. @param {string} name */
export const codeRef = (name) => name ? '`' + name.replace(/[\\`]/g, '\\$&').replace(/\r?\n/g, ' ') + '`' : '';

/** @typedef {{ kind: 'text' | 'code' | 'control', text: string }} Run */

/** @param {string} text @returns {Run[]} */
function parseInline(text) {
  /** @type {Run[]} */
  const runs = [];
  let end = 0;
  for (const match of text.matchAll(/`((?:\\[\\`]|[^`\\\n]|\\(?![\\`]))+)`|\{control:([^{}\n]+)\}/g)) {
    const at = match.index ?? 0;
    if (at > end) runs.push({ kind: 'text', text: text.slice(end, at) });
    const [, code, control] = match;
    runs.push(code === undefined ? { kind: 'control', text: control } : { kind: 'code', text: code.replace(/\\([\\`])/g, '$1') });
    end = at + match[0].length;
  }
  if (end < text.length) runs.push({ kind: 'text', text: text.slice(end) });
  return runs;
}

/** @param {Run} run @param {(text: string) => string} [content] */
export function runHTML({ kind, text }, content = esc) {
  const html = content(text.replace(/\n/g, ' '));
  if (kind === 'code') return `<code class="lean-code${text.length <= SHORT ? ' whole' : ''}">${html}</code>`;
  if (kind === 'control') return `<span class="control-ref">${html}</span>`;
  return html;
}

/** @param {string} source @param {BoardWords} words */
const worded = (source, words) => source.replace(/\{canvasLevel(?::(\d+)|(s))?\}/g, (_, number, plural) =>
  number ? words.name(Number(number)) : plural ? words.levels : words.level);

// Text that stands in one line, such as a title or a goal, takes the same
// inline markup as a paragraph. Attributes and drawings take it bare or as runs.

/** @param {string} source @param {BoardWords} words */
export const inlineHTML = (source, words) => inlineRuns(source, words).map((run) => runHTML(run)).join('');

/** @param {string} source @param {BoardWords} words */
export const inlineRuns = (source, words) => parseInline(source).map((run) => run.kind === 'text' ? { ...run, text: worded(run.text, words) } : run);

/** @param {string} source @param {BoardWords} [words] */
export const plainText = (source, words) => (words ? inlineRuns(source, words) : parseInline(source)).map((run) => run.text).join('');

/** @param {string} source @param {BoardWords} words */
export function campaignHTML(source, words) {
  return source.split(/^```lean[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm).map((part, i) => i % 2
    ? `<pre class="lean-example"><code class="lean-code">${leanHTML(part)}</code></pre>`
    : part.trim().split(/\n[ \t]*\n+/).filter(Boolean).map((p) => `<p>${inlineHTML(p, words)}</p>`).join('')).join('');
}
