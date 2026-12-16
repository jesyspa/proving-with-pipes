// @ts-check
// Campaign prose to HTML: paragraphs, `inline Lean` and highlighted ```lean
// blocks. Each editor names the levels of its board in its own
// words, which replace the authored {canvasLevel}, {canvasLevels} and
// {canvasLevel:n}.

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

/** @param {string} text */
const inline = (text) => text.split(/`([^`\n]+)`/g).map((part, i) => i % 2
  ? `<code class="lean-code${part.length <= SHORT ? ' whole' : ''}">${esc(part)}</code>` : esc(part).replace(/\n/g, ' ')).join('');

/** @param {string} source @param {BoardWords} words */
const worded = (source, words) => source.replace(/\{canvasLevel(?::(\d+)|(s))?\}/g, (_, number, plural) =>
  number ? words.name(Number(number)) : plural ? words.levels : words.level);

// Text that stands in one line, such as a title or a goal, takes the same
// inline markup as a paragraph. Attributes and drawings take it bare or as runs.

/** @param {string} source @param {BoardWords} words */
export const inlineHTML = (source, words) => inline(worded(source, words));

/** Plain and code runs by turns. @param {string} source @param {BoardWords} words */
export const inlineRuns = (source, words) => worded(source, words).split(/`([^`\n]+)`/g);

/** @param {string} source @param {BoardWords} words */
export const plainText = (source, words) => inlineRuns(source, words).join('');

/** @param {string} source @param {BoardWords} words */
export function campaignHTML(source, words) {
  const text = worded(source, words);
  return text.split(/^```lean[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm).map((part, i) => i % 2
    ? `<pre class="lean-example"><code class="lean-code">${leanHTML(part)}</code></pre>`
    : part.trim().split(/\n[ \t]*\n+/).filter(Boolean).map((p) => `<p>${inline(p)}</p>`).join('')).join('');
}
