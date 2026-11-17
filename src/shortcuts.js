import { ELEMENT_TYPES, APP_COMMANDS } from './elements.js';

export const SHORTCUT_STORAGE_KEY = 'scriptsolo_shortcuts_v1';

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

export function detectIsMac(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return true;
  const platform = nav.platform || nav.userAgent || '';
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

/**
 * Returns default shortcut map keyed by element id or command id.
 * @param {'writersolo'|'numeric'} preset
 */
export function getDefaultShortcuts(preset = 'writersolo') {
  const map = {};
  for (const el of ELEMENT_TYPES) {
    const src = preset === 'numeric' ? el.numericShortcut : el.defaultShortcut;
    map[el.id] = src ? normalizeBinding(src) : null;
  }
  for (const cmd of APP_COMMANDS) {
    map[cmd.id] = cmd.defaultShortcut ? normalizeBinding(cmd.defaultShortcut) : null;
  }
  return map;
}

export function normalizeBinding(binding) {
  if (!binding || !binding.code) return null;
  return {
    mod: Boolean(binding.mod),
    ctrl: Boolean(binding.ctrl),
    alt: Boolean(binding.alt),
    shift: Boolean(binding.shift),
    code: String(binding.code),
  };
}

export function bindingsEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Boolean(a.mod) === Boolean(b.mod) &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.alt) === Boolean(b.alt) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    a.code === b.code
  );
}

/**
 * Converts a KeyboardEvent into a normalized binding object, or null if it's
 * a lone modifier key or invalid plain typing key without modifiers.
 */
export function bindingFromEvent(event, isMac = detectIsMac()) {
  if (!event || !event.code || MODIFIER_CODES.has(event.code)) {
    return null;
  }
  const mod = isMac ? Boolean(event.metaKey) : Boolean(event.ctrlKey);
  const ctrl = isMac ? Boolean(event.ctrlKey) : false;
  const alt = Boolean(event.altKey);
  const shift = Boolean(event.shiftKey);
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(event.code);

  // Require at least one non-shift modifier (or function key) so normal typing isn't captured
  if (!mod && !ctrl && !alt && !isFunctionKey) {
    return null;
  }

  return {
    mod,
    ctrl,
    alt,
    shift,
    code: event.code,
  };
}

/**
 * Checks if a KeyboardEvent matches a stored shortcut binding.
 */
export function matchesShortcut(event, binding, isMac = detectIsMac()) {
  if (!binding || !binding.code || !event) return false;
  const eventMod = isMac ? Boolean(event.metaKey) : Boolean(event.ctrlKey);
  const eventCtrl = isMac ? Boolean(event.ctrlKey) : false;

  if (Boolean(binding.mod) !== eventMod) return false;
  if (Boolean(binding.ctrl) !== eventCtrl) return false;
  if (Boolean(binding.alt) !== Boolean(event.altKey)) return false;
  if (Boolean(binding.shift) !== Boolean(event.shiftKey)) return false;

  return event.code === binding.code;
}

/**
 * Finds the action ID matching a KeyboardEvent in a shortcut map.
 */
export function findMatchingAction(event, shortcutMap, isMac = detectIsMac()) {
  if (!shortcutMap || MODIFIER_CODES.has(event.code)) return null;
  for (const [actionId, binding] of Object.entries(shortcutMap)) {
    if (binding && matchesShortcut(event, binding, isMac)) {
      return actionId;
    }
  }
  return null;
}

/**
 * Returns any conflicting action IDs that already use the same binding.
 */
export function findConflicts(shortcutMap, targetId, candidateBinding) {
  if (!candidateBinding) return [];
  const conflicts = [];
  for (const [id, existing] of Object.entries(shortcutMap)) {
    if (id !== targetId && existing && bindingsEqual(existing, candidateBinding)) {
      conflicts.push(id);
    }
  }
  return conflicts;
}

const CODE_DISPLAY_MAP = {
  Slash: '/',
  Backslash: '\\',
  Period: '.',
  Comma: ',',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'Space',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

export function formatKeyCode(code) {
  if (!code) return '';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return CODE_DISPLAY_MAP[code] || code;
}

export function formatShortcut(binding, isMac = detectIsMac()) {
  if (!binding || !binding.code) return 'Unassigned';
  const parts = [];
  if (isMac) {
    if (binding.ctrl) parts.push('⌃');
    if (binding.alt) parts.push('⌥');
    if (binding.shift) parts.push('⇧');
    if (binding.mod) parts.push('⌘');
    parts.push(formatKeyCode(binding.code));
    return parts.join('');
  }
  if (binding.mod || binding.ctrl) parts.push('Ctrl');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  parts.push(formatKeyCode(binding.code));
  return parts.join('+');
}

export function loadShortcuts(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const defaults = getDefaultShortcuts('writersolo');
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const merged = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (key in parsed) {
        merged[key] = parsed[key] ? normalizeBinding(parsed[key]) : null;
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveShortcuts(shortcutMap, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(shortcutMap));
  } catch {
    // Ignore storage quota errors
  }
}
