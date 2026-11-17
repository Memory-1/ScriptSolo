/**
 * Canonical definitions for all 14 WriterSolo-compatible screenplay elements.
 */

export const ELEMENT_TYPES = [
  {
    id: 'scene',
    label: 'Scene',
    shortLabel: 'Scene',
    aliases: ['scene heading', 'slugline', 'slug'],
    description: 'Scene heading (INT./EXT. LOCATION - TIME)',
    uppercase: true,
    nextOnEnter: 'action',
    tabTarget: 'action',
    defaultShortcut: { alt: true, code: 'KeyS' },
    numericShortcut: { ctrl: true, code: 'Digit1' },
  },
  {
    id: 'action',
    label: 'Action',
    shortLabel: 'Action',
    aliases: ['description', 'stage direction'],
    description: 'Action or visual description',
    uppercase: false,
    nextOnEnter: 'action',
    tabTarget: 'character',
    defaultShortcut: { alt: true, code: 'KeyA' },
    numericShortcut: { ctrl: true, code: 'Digit2' },
  },
  {
    id: 'character',
    label: 'Character',
    shortLabel: 'Char',
    aliases: ['speaker', 'char'],
    description: 'Character cue above dialogue',
    uppercase: true,
    nextOnEnter: 'dialogue',
    tabTarget: 'parenthetical',
    defaultShortcut: { alt: true, code: 'KeyC' },
    numericShortcut: { ctrl: true, code: 'Digit3' },
  },
  {
    id: 'parenthetical',
    label: 'Parenthetical',
    shortLabel: 'Parens',
    aliases: ['parens', 'parans', 'wryly'],
    description: 'Actor direction inside parentheses',
    uppercase: false,
    nextOnEnter: 'dialogue',
    tabTarget: 'dialogue',
    defaultShortcut: { alt: true, code: 'KeyP' },
    numericShortcut: { ctrl: true, code: 'Digit4' },
  },
  {
    id: 'dialogue',
    label: 'Dialogue',
    shortLabel: 'Dialogue',
    aliases: ['speech', 'dialog'],
    description: 'Spoken character dialogue',
    uppercase: false,
    nextOnEnter: 'action',
    tabTarget: 'parenthetical',
    defaultShortcut: { alt: true, code: 'KeyD' },
    numericShortcut: { ctrl: true, code: 'Digit5' },
  },
  {
    id: 'transition',
    label: 'Transition',
    shortLabel: 'Trans',
    aliases: ['cut', 'fade'],
    description: 'Scene transition (CUT TO:, FADE OUT.)',
    uppercase: true,
    nextOnEnter: 'scene',
    tabTarget: 'scene',
    defaultShortcut: { alt: true, code: 'KeyT' },
    numericShortcut: { ctrl: true, code: 'Digit6' },
  },
  {
    id: 'shot',
    label: 'Shot',
    shortLabel: 'Shot',
    aliases: ['camera', 'angle'],
    description: 'Camera shot or angle (CLOSE ON, POV)',
    uppercase: true,
    nextOnEnter: 'action',
    tabTarget: 'action',
    defaultShortcut: { alt: true, code: 'KeyH' },
    numericShortcut: { ctrl: true, code: 'Digit7' },
  },
  {
    id: 'text',
    label: 'Text',
    shortLabel: 'Text',
    aliases: ['general', 'plain'],
    description: 'General unformatted text line',
    uppercase: false,
    nextOnEnter: 'text',
    tabTarget: 'action',
    defaultShortcut: { alt: true, code: 'KeyX' },
    numericShortcut: { ctrl: true, code: 'Digit8' },
  },
  {
    id: 'note',
    label: 'Note',
    shortLabel: 'Note',
    aliases: ['script note', 'comment'],
    description: 'Non-printing inline writer note',
    uppercase: false,
    nextOnEnter: 'action',
    tabTarget: 'outline',
    defaultShortcut: { alt: true, code: 'KeyN' },
    numericShortcut: { ctrl: true, code: 'Digit9' },
  },
  {
    id: 'outline',
    label: 'Outline',
    shortLabel: 'Outline',
    aliases: ['synopsis', 'beat'],
    description: 'Structural outline beat or synopsis',
    uppercase: false,
    nextOnEnter: 'scene',
    tabTarget: 'scene',
    defaultShortcut: { alt: true, code: 'KeyO' },
    numericShortcut: { ctrl: true, code: 'Digit0' },
  },
  {
    id: 'new_act',
    label: 'New Act',
    shortLabel: 'New Act',
    aliases: ['act start', 'act'],
    description: 'Act opening marker (ACT ONE)',
    uppercase: true,
    nextOnEnter: 'scene',
    tabTarget: 'end_act',
    defaultShortcut: { alt: true, code: 'KeyV' },
    numericShortcut: { ctrl: true, shift: true, code: 'Digit1' },
  },
  {
    id: 'end_act',
    label: 'End Act',
    shortLabel: 'End Act',
    aliases: ['act end'],
    description: 'Act closing marker (END OF ACT ONE)',
    uppercase: true,
    nextOnEnter: 'new_act',
    tabTarget: 'new_act',
    defaultShortcut: { alt: true, code: 'KeyE' },
    numericShortcut: { ctrl: true, shift: true, code: 'Digit2' },
  },
  {
    id: 'sequence',
    label: 'Sequence',
    shortLabel: 'Sequence',
    aliases: ['seq', 'section'],
    description: 'Sequence header grouping multiple scenes',
    uppercase: true,
    nextOnEnter: 'outline',
    tabTarget: 'scene',
    defaultShortcut: { alt: true, code: 'KeyQ' },
    numericShortcut: { ctrl: true, shift: true, code: 'Digit3' },
  },
  {
    id: 'dual',
    label: 'Dual Dialogue',
    shortLabel: 'Dual',
    aliases: ['duel', 'dual dialogue', 'side by side'],
    description: 'Toggle side-by-side Dual Dialogue on speaking block',
    uppercase: false,
    isModifierToggle: true,
    nextOnEnter: 'action',
    tabTarget: 'dialogue',
    defaultShortcut: { mod: true, code: 'KeyD' },
    numericShortcut: { mod: true, code: 'KeyD' },
  },
];

export const ELEMENT_MAP = Object.fromEntries(
  ELEMENT_TYPES.map((el) => [el.id, el])
);

export const APP_COMMANDS = [
  {
    id: 'cmd_save',
    label: 'Save Document',
    description: 'Save current script',
    defaultShortcut: { mod: true, code: 'KeyS' },
  },
  {
    id: 'cmd_open',
    label: 'Import / Open File',
    description: 'Open .script.json, .fountain, .fdx, or .txt',
    defaultShortcut: { mod: true, code: 'KeyO' },
  },
  {
    id: 'cmd_new',
    label: 'New Script',
    description: 'Start a fresh blank script',
    defaultShortcut: { mod: true, shift: true, code: 'KeyN' },
  },
  {
    id: 'cmd_undo',
    label: 'Undo',
    description: 'Undo last edit',
    defaultShortcut: { mod: true, code: 'KeyZ' },
  },
  {
    id: 'cmd_redo',
    label: 'Redo',
    description: 'Redo previously undone edit',
    defaultShortcut: { mod: true, shift: true, code: 'KeyZ' },
  },
  {
    id: 'cmd_find',
    label: 'Find & Replace',
    description: 'Open Find & Replace bar',
    defaultShortcut: { mod: true, code: 'KeyF' },
  },
  {
    id: 'cmd_print',
    label: 'Print / Export PDF',
    description: 'Print formatted screenplay or save as PDF',
    defaultShortcut: { mod: true, code: 'KeyP' },
  },
  {
    id: 'cmd_shortcuts',
    label: 'Customize Shortcuts',
    description: 'Open Keyboard Shortcuts settings',
    defaultShortcut: { mod: true, code: 'Slash' },
  },
];

export function getElementDef(type) {
  return ELEMENT_MAP[type] || ELEMENT_MAP.action;
}

export function isUpperCaseElement(type) {
  return Boolean(getElementDef(type).uppercase);
}

/**
 * Formats text according to element rules (e.g., uppercase for scene/character,
 * parenthetical wrapping when converting an existing non-empty line).
 */
export function formatTextForElement(
  text,
  type,
  { wrapParens = false, unwrapParens = false } = {}
) {
  let out = text ?? '';
  if (unwrapParens) {
    const trimmed = out.trim();
    if (trimmed.startsWith('(') && trimmed.endsWith(')') && trimmed.length >= 2) {
      out = trimmed.slice(1, -1).trim();
    }
  }
  if (isUpperCaseElement(type)) {
    out = out.toUpperCase();
  }
  if (type === 'parenthetical' && wrapParens) {
    const trimmed = out.trim();
    if (trimmed === '') {
      out = '()';
    } else if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) {
      const inner = trimmed.replace(/^\(+|\)+$/g, '').trim();
      out = `(${inner})`;
    }
  }
  return out;
}

export const SCENE_PREFIX_SUGGESTIONS = [
  'INT. ',
  'EXT. ',
  'INT./EXT. ',
  'EXT./INT. ',
  'I/E. ',
];

export const SCENE_TIME_SUGGESTIONS = [
  'DAY',
  'NIGHT',
  'MORNING',
  'AFTERNOON',
  'EVENING',
  'DAWN',
  'DUSK',
  'CONTINUOUS',
  'LATER',
  'MOMENTS LATER',
  'SAME TIME',
];

export const TRANSITION_SUGGESTIONS = [
  'CUT TO:',
  'SMASH CUT TO:',
  'MATCH CUT TO:',
  'JUMP CUT TO:',
  'DISSOLVE TO:',
  'FADE IN:',
  'FADE OUT.',
  'FADE TO BLACK.',
  'HARD CUT TO:',
  'TIME CUT:',
];
