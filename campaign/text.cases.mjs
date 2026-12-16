import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignHTML, codeRef, inlineHTML, inlineRuns, plainText } from './text.mjs';

const layers = { level: 'layer', levels: 'layers', name: (n) => `layer ${n}` };

test('campaign prose renders paragraphs, inline Lean and Lean blocks in the editor’s words', () => {
  const html = campaignHTML('Use `p ∧ q` on {canvasLevel:2}.\n\nAll {canvasLevels}:\n\n```lean\ntheorem t : 1 = 1 -- note\n```', layers);
  assert.equal(html, '<p>Use <code class="lean-code whole">p ∧ q</code> on layer 2.</p>'
    + '<p>All layers:</p>'
    + '<pre class="lean-example"><code class="lean-code"><span class="lean-keyword">theorem</span> t <span class="lean-operator">:</span> '
    + '<span class="lean-number">1</span> <span class="lean-operator">=</span> <span class="lean-number">1</span> <span class="lean-comment">-- note</span></code></pre>');
  assert.equal(campaignHTML('<b>{canvasLevel}</b>', layers), '<p>&lt;b&gt;layer&lt;/b&gt;</p>');
});

test('control references are escaped and inert, and code stays literal', () => {
  const name = '«x`\\{control:Y}»';
  const source = `${codeRef(name)} {control:<X>}`;
  assert.deepEqual(inlineRuns(source, layers), [
    { kind: 'code', text: name }, { kind: 'text', text: ' ' }, { kind: 'control', text: '<X>' },
  ]);
  assert.equal(plainText(source, layers), `${name} <X>`);
  assert.match(inlineHTML(source, layers), /<span class="control-ref">&lt;X&gt;<\/span>/);
  const fenced = campaignHTML('```lean\n-- {control:X} {canvasLevel} `Y`\n```', layers);
  assert.match(fenced, /<pre\b.*\{control:X\} \{canvasLevel\} `Y`/);
  assert.doesNotMatch(fenced, /control-ref/);
});
