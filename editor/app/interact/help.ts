import { needsClosure } from '../../../campaign/needs.mjs';
import type { ControlFeature } from '../../../campaign/control-features.mjs';
import type { ChapterOutline } from '../../../campaign/schema.mjs';
import type { Step } from './walkthrough.ts';
import { inline, plain } from './dialog.ts';
import { esc } from '../../../campaign/text.mjs';

type Row = [feature: ControlFeature, action: string, mouse: string, key: string];

export const controlGroups: [heading: string, rows: Row[]][] = [
  ['Pipes', [
    ['pipe', 'Pipe', 'Drag port to port, or click both', 'Enter on each port'],
    ['pipe', 'Cancel', 'Right-click', 'Esc'],
  ]],
  ['Blocks', [
    ['blocks', 'Place block', 'Click it, then the board; or drag it in', '1–9, 0 or P for list, then Enter (places under the pointer)'],
    ['blocks', 'Keep placing', 'Shift-click', 'Shift+Enter'],
    ['blocks', 'Set hotkey slot', 'Drag a block onto the bar', ''],
    ['blocks', 'Clear hotkey slot', 'Drag it off the bar', ''],
    ['parts', 'Move block', 'Drag', ''],
    ['parts', 'Delete', 'Hover or select, then {control:Delete}', 'Del'],
  ]],
  ['Zones and functions', [
    ['size-part', 'Size a part', 'Draw a zone or Match on the board; drag an edge to resize', 'Arrows on corner'],
    ['rename-input', 'Edit input', 'Double-click its output', 'F2'],
    ['add-input', 'Add input', '{control:+} on the zone', 'I'],
    ['build', '{control:Use function}', 'Hover or select an output, then {control:Use function}', 'A'],
    ['step-count', 'Change number or `Apply` inputs', 'Hover or select, then {control:−} or {control:+}', '[, ]'],
    ['blueprint', '{control:Make blueprint}', 'Hover or select, then {control:Make blueprint}; {control:Turn back into a block} or {control:Turn back into a zone} reverses it', 'B'],
  ]],
  ['View', [
    ['view', 'Pan', 'Drag empty space', ''],
    ['view', 'Zoom', 'Wheel', '+, −'],
    ['view', 'Fit the board', '', 'F'],
    ['layers', 'Show layers', 'Drag the left arrow for the lowest layer, the right for the highest', '↑ or ↓ on a handle'],
    ['layers', 'Move a block between layers', 'Hover or select, then {control:Raise} or {control:Lower}', 'PgUp, PgDn'],
    ['view', 'Light or dark', '{control:Menu}', 'T'],
  ]],
  ['Undo and hints', [
    ['undo', 'Undo, redo', '{control:Undo}, {control:Redo}', 'Ctrl+Z, Ctrl+Y'],
    ['hint', 'Hint', '{control:Show hint}', ''],
  ]],
];

type Status = 'met' | 'new' | 'unmet';

export function helpControls(topics: readonly ChapterOutline[], c: number, i: number, hint = true) {
  const needs = needsClosure(topics, c);
  const earlier = new Set(topics.filter(({ id }) => needs.has(id)).flatMap(({ controls }) => Object.keys(controls ?? {})));
  const status = (feature: ControlFeature): Status => {
    if (feature === 'hint' && !hint) return 'unmet';
    if (earlier.has(feature)) return 'met';
    const first = topics[c].controls?.[feature];
    // Where the campaign begins every control is new, so marking them all would say nothing.
    const opening = i === 0 && needs.size === 0;
    return first === undefined || first > i ? 'unmet' : first === i && !opening ? 'new' : 'met';
  };
  return controlGroups.map(([heading, rows]) => ({ heading, rows: rows.map(row => ({ row, status: status(row[0]) })) }));
}

export const allControls = () => controlGroups.map(([heading, rows]) => ({ heading, rows: rows.map(row => ({ row, status: 'met' as const })) }));

const groupSteps: Record<string, readonly Step[]> = {
  Pipes: ['pipes'], Blocks: ['blocks', 'hotkeys', 'selected'],
  'Zones and functions': ['apply', 'count', 'blueprint'],
  View: ['layers', 'raise'],
};
const rowSteps: Record<string, Step> = {
  'Set hotkey slot': 'hotkeys', 'Move block': 'selected',
  'Use function': 'apply', 'Change number or Apply inputs': 'count', 'Make blueprint': 'blueprint',
  'Show layers': 'layers', 'Move a block between layers': 'raise',
};

export function controlsTable(groups: ReturnType<typeof helpControls>, available: (id: Step) => boolean = () => false) {
  const link = (id: Step | undefined, label: string) => id && available(id)
    ? ` <button type="button" class="help-step" data-show-step="${id}" aria-label="Show me: ${esc(plain(label))}">Show me</button>` : '';
  return `<div class="controls-scroll" role="region" aria-label="Control list" tabindex="0"><table class="controls"><thead><tr><th scope="col">Action</th><th scope="col">Mouse</th><th scope="col">Key</th></tr></thead>${
    groups.map(({ heading, rows }) => {
      const groupStep = groupSteps[heading]?.find(available);
      return `<tbody${!groupStep && rows.every(({ status }) => status === 'unmet') ? ' data-unmet' : ''}>
      <tr class="controls-group"><th scope="rowgroup" colspan="3">${heading}${link(groupStep, heading)}</th></tr>${
        rows.map(({ row: [, action, mouse, key], status }) => `<tr${status === 'unmet' ? ' data-unmet' : ''}><th scope="row">${inline(action)}${
          status === 'new' ? ' <span class="control-new">New</span>' : ''}${rowSteps[plain(action)] === groupStep ? '' : link(rowSteps[plain(action)], action)}</th><td>${inline(mouse)}</td><td>${esc(key)}</td></tr>`).join('')
      }</tbody>`;
    }).join('')}</table></div>`;
}
