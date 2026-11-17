import { ELEMENT_TYPES, ELEMENT_MAP, formatTextForElement } from '../src/elements.js';
import {
  bindingFromEvent,
  findConflicts,
  findMatchingAction,
  formatShortcut,
  getDefaultShortcuts,
  loadShortcuts,
  saveShortcuts,
} from '../src/shortcuts.js';
import {
  HEADING_KEEP_WITH_NEXT_TYPES,
  analyzeDocument,
  applyFormatToBlocks,
  computeRenderGroups,
  createBlock,
  createHistoryManager,
  createSampleDocument,
  mergeBlockWithPrevious,
  paginateByOffsets,
  splitBlockOnEnter,
} from '../src/model.js';
import {
  importDocumentByFilename,
  parseFdx,
  parseFountain,
  parsePlainText,
  parseScriptJson,
  serializeFdx,
  serializeFountain,
  serializePlainText,
  serializeScriptJson,
} from '../src/formats.js';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    print(`FAIL: ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  passed += 1;
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    failed += 1;
    print(`FAIL: ${msg}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  passed += 1;
}

// 1. All 14 requested element types present
const expectedIds = [
  'scene',
  'action',
  'character',
  'parenthetical',
  'dialogue',
  'transition',
  'shot',
  'text',
  'note',
  'outline',
  'new_act',
  'end_act',
  'sequence',
  'dual',
];
assertEqual(ELEMENT_TYPES.length, 14, 'Should define all 14 element types');
for (const id of expectedIds) {
  assert(Boolean(ELEMENT_MAP[id]), `Element "${id}" exists in ELEMENT_MAP`);
}
assert(
  ELEMENT_MAP.parenthetical.aliases.includes('parans') &&
    ELEMENT_MAP.parenthetical.aliases.includes('parens'),
  'Parenthetical includes parens/parans aliases'
);
assert(
  ELEMENT_MAP.dual.aliases.includes('duel'),
  'Dual includes duel alias'
);

// 2. Formatting helpers
assertEqual(formatTextForElement('int. cafe - day', 'scene'), 'INT. CAFE - DAY', 'Scene uppercased');
assertEqual(formatTextForElement('', 'parenthetical', { wrapParens: true }), '()', 'Empty paren wraps to ()');
assertEqual(formatTextForElement('whispering', 'parenthetical', { wrapParens: true }), '(whispering)', 'Paren wraps text');

// 3. Customizable shortcuts & key event matching
const macDefaults = getDefaultShortcuts('writersolo');
assertEqual(formatShortcut(macDefaults.scene, true), '⌥S', 'Mac Scene shortcut formatting');
assertEqual(formatShortcut(macDefaults.dual, true), '⌘D', 'Mac Dual shortcut formatting');
assertEqual(formatShortcut(macDefaults.dual, false), 'Ctrl+D', 'Win/Linux Dual shortcut formatting');

// Simulate Mac Option+S (event.key is 'ß' on macOS, but event.code is 'KeyS')
const optSEvent = { altKey: true, metaKey: false, ctrlKey: false, shiftKey: false, code: 'KeyS', key: 'ß' };
assertEqual(findMatchingAction(optSEvent, macDefaults, true), 'scene', 'Matches Mac Option+S via event.code');

const cmdDEvent = { altKey: false, metaKey: true, ctrlKey: false, shiftKey: false, code: 'KeyD', key: 'd' };
assertEqual(findMatchingAction(cmdDEvent, macDefaults, true), 'dual', 'Matches Mac Cmd+D');

// Custom shortcut recording & conflict detection
const customBinding = bindingFromEvent(
  { altKey: false, metaKey: true, ctrlKey: false, shiftKey: true, code: 'Digit4' },
  true
);
assert(customBinding && customBinding.mod && customBinding.shift && customBinding.code === 'Digit4', 'Records Cmd+Shift+4');

const mockMap = new Map();
const mockStorage = {
  getItem: (k) => mockMap.get(k) ?? null,
  setItem: (k, v) => mockMap.set(k, v),
};
const modified = { ...macDefaults, sequence: customBinding };
saveShortcuts(modified, mockStorage);
const reloaded = loadShortcuts(mockStorage);
assertEqual(reloaded.sequence.code, 'Digit4', 'Custom shortcut persists across storage reload');
assertEqual(findConflicts(modified, 'shot', customBinding).join(','), 'sequence', 'Detects shortcut conflict');

// Reject lone modifier or plain typing key
assertEqual(bindingFromEvent({ code: 'ShiftLeft', shiftKey: true }, true), null, 'Rejects lone modifier');
assertEqual(bindingFromEvent({ code: 'KeyA' }, true), null, 'Rejects plain unmodified key');

// 4. Document model, Dual Dialogue, Enter/Backspace, Undo/Redo
let blocks = [
  createBlock('character', 'MAYA'),
  createBlock('dialogue', 'Line one.'),
  createBlock('character', 'LEO'),
  createBlock('parenthetical', '(smiling)'),
  createBlock('dialogue', 'Line two.'),
];
const dualRes = applyFormatToBlocks(blocks, 4, 4, 'dual');
assert(dualRes.changed, 'Dual toggle changes speaking turn');
assert(dualRes.blocks[2].dual && dualRes.blocks[3].dual && dualRes.blocks[4].dual, 'Entire speaking turn marked dual');
assert(!dualRes.blocks[0].dual && !dualRes.blocks[1].dual, 'Previous turn remains left column');

const groups = computeRenderGroups(dualRes.blocks);
assertEqual(groups.length, 1, 'Adjacent speaking turns pair into one dual_pair group');
assertEqual(groups[0].kind, 'dual_pair', 'Group kind is dual_pair');
assertEqual(groups[0].left.length, 2, 'Left column has 2 blocks');
assertEqual(groups[0].right.length, 3, 'Right column has 3 blocks');

// Enter flow
const enterChar = splitBlockOnEnter([createBlock('character', 'MAYA')], 0, 4);
assertEqual(enterChar.blocks[1].type, 'dialogue', 'Enter after character creates dialogue');
const enterEmptyDial = splitBlockOnEnter([createBlock('dialogue', '')], 0, 0);
assertEqual(enterEmptyDial.blocks[0].type, 'action', 'Enter on empty dialogue converts to action');
const enterEmptyParen = splitBlockOnEnter([createBlock('parenthetical', '()')], 0, 1);
assertEqual(enterEmptyParen.blocks[0].type, 'dialogue', 'Enter on empty () parenthetical converts to dialogue');
assertEqual(enterEmptyParen.blocks[0].text, '', 'Enter on empty () parenthetical clears ()');

// Switching to and away from parenthetical removes surrounding parentheses
const toParen = applyFormatToBlocks([createBlock('character', '')], 0, 0, 'parenthetical');
assertEqual(toParen.blocks[0].text, '()', 'Switching empty line to parenthetical inserts ()');
assertEqual(toParen.caretPos, 1, 'Caret placed inside ()');
const awayToDial = applyFormatToBlocks(toParen.blocks, 0, 0, 'dialogue');
assertEqual(awayToDial.blocks[0].text, '', 'Switching away from () removes parentheses');
assertEqual(awayToDial.caretPos, 0, 'Caret resets to 0 when () cleared');
const filledParenToChar = applyFormatToBlocks(
  [createBlock('parenthetical', '(whispering)')],
  0,
  0,
  'character'
);
assertEqual(
  filledParenToChar.blocks[0].text,
  'WHISPERING',
  'Switching filled parenthetical away strips parens and applies target casing'
);

// Merge on backspace
const merged = mergeBlockWithPrevious(
  [createBlock('action', 'Hello '), createBlock('action', 'world')],
  1
);
assert(merged.merged, 'Backspace at offset 0 merges blocks');
assertEqual(merged.blocks[0].text, 'Hello world', 'Merged text matches');

// History undo/redo
const sample = createSampleDocument();
const hist = createHistoryManager(sample);
const modifiedDoc = {
  ...sample,
  blocks: [...sample.blocks, createBlock('action', 'Fade out slowly.')],
};
hist.push(modifiedDoc, { index: modifiedDoc.blocks.length - 1, offset: 5 });
assert(hist.canUndo(), 'Can undo after push');
const undone = hist.undo();
assertEqual(undone.doc.blocks.length, sample.blocks.length, 'Undo restores original block count');
const redone = hist.redo();
assertEqual(redone.doc.blocks.length, sample.blocks.length + 1, 'Redo restores added block');

// Document analysis
const analysis = analyzeDocument(sample);
assertEqual(analysis.stats.scenes, 1, 'Sample has 1 scene');
assert(analysis.characters.some((c) => c.name === 'MAYA'), 'Sample extracts MAYA character');

// 5. Round-trip formats (.script.json, .fountain, .fdx, .txt)
// 5a. JSON
const jsonStr = serializeScriptJson(sample);
const fromJson = parseScriptJson(jsonStr);
assertEqual(fromJson.blocks.length, sample.blocks.length, 'JSON round-trip preserves block count');
assertEqual(fromJson.titlePage.title, sample.titlePage.title, 'JSON round-trip preserves title');

// 5b. Fountain
const fountainStr = serializeFountain(sample);
assert(fountainStr.includes('LEO ^'), 'Fountain serializes dual dialogue with ^');
assert(fountainStr.includes('[[Keep the pacing snappy'), 'Fountain serializes notes');
assert(fountainStr.includes('# SEQUENCE 1: THE SETUP'), 'Fountain serializes sequence');
assert(fountainStr.includes('> ACT ONE <'), 'Fountain serializes new_act');
const fromFountain = parseFountain(fountainStr);
assertEqual(fromFountain.titlePage.title, 'THE COFFEE SHOP HEIST', 'Fountain parses title');
assert(fromFountain.blocks.some((b) => b.type === 'sequence'), 'Fountain parses sequence');
assert(fromFountain.blocks.some((b) => b.type === 'new_act'), 'Fountain parses new_act');
assert(fromFountain.blocks.some((b) => b.type === 'end_act'), 'Fountain parses end_act');
assert(fromFountain.blocks.some((b) => b.type === 'note'), 'Fountain parses note');
assert(fromFountain.blocks.some((b) => b.type === 'outline'), 'Fountain parses outline');
assert(fromFountain.blocks.some((b) => b.type === 'shot'), 'Fountain parses shot');
assert(fromFountain.blocks.some((b) => b.type === 'character' && b.dual), 'Fountain parses dual dialogue ^');

// 5c. FDX (Final Draft XML)
const fdxStr = serializeFdx(sample);
assert(fdxStr.includes('<FinalDraft'), 'FDX generates FinalDraft root');
assert(fdxStr.includes('<DualDialogue>'), 'FDX generates DualDialogue wrapper');
const fromFdx = parseFdx(fdxStr);
assertEqual(fromFdx.blocks.length, sample.blocks.length, 'FDX round-trip preserves all blocks');
assert(fromFdx.blocks.some((b) => b.type === 'sequence'), 'FDX round-trip preserves sequence');
assert(fromFdx.blocks.some((b) => b.type === 'new_act'), 'FDX round-trip preserves new_act');
assert(fromFdx.blocks.some((b) => b.type === 'end_act'), 'FDX round-trip preserves end_act');
assert(fromFdx.blocks.some((b) => b.type === 'note'), 'FDX round-trip preserves note');
assert(fromFdx.blocks.some((b) => b.type === 'outline'), 'FDX round-trip preserves outline');
assert(fromFdx.blocks.some((b) => b.type === 'character' && b.dual), 'FDX round-trip preserves dual dialogue');

// 5d. Plain Text
const txtStr = serializePlainText(sample);
const fromTxt = parsePlainText(txtStr);
assert(fromTxt.blocks.some((b) => b.type === 'scene'), 'Plain text importer detects scene heading');
assert(fromTxt.blocks.some((b) => b.type === 'note'), 'Plain text importer restores [NOTE: ...]');

// Unified importer dispatch
assertEqual(importDocumentByFilename('my_movie.script.json', jsonStr).blocks.length, sample.blocks.length, 'Unified importer handles .script.json');
assert(importDocumentByFilename('my_movie.fdx', fdxStr).blocks.length === sample.blocks.length, 'Unified importer handles .fdx');
assert(importDocumentByFilename('my_movie.fountain', fountainStr).blocks.length > 5, 'Unified importer handles .fountain');

// 6. Pagination across pages
assertEqual(JSON.stringify(paginateByOffsets([], 864)), '[[]]', 'Empty pagination returns single empty page');

const singlePage = paginateByOffsets(
  [
    { index: 0, top: 0, bottom: 30, keepWithNext: true },
    { index: 1, top: 40, bottom: 90, keepWithNext: false },
  ],
  100
);
assertEqual(JSON.stringify(singlePage), '[[0,1]]', 'Items fitting within page height stay on page 1');

const multiPage = paginateByOffsets(
  [
    { index: 0, top: 0, bottom: 45, keepWithNext: false },
    { index: 1, top: 50, bottom: 95, keepWithNext: false },
    { index: 2, top: 100, bottom: 145, keepWithNext: false },
    { index: 3, top: 150, bottom: 195, keepWithNext: false },
  ],
  100
);
assertEqual(JSON.stringify(multiPage), '[[0,1],[2,3]]', 'Overflowing items jump onto page 2');

const orphanHeading = paginateByOffsets(
  [
    { index: 0, top: 0, bottom: 70, keepWithNext: false },
    { index: 1, top: 75, bottom: 95, keepWithNext: true },
    { index: 2, top: 100, bottom: 130, keepWithNext: false },
  ],
  100
);
assertEqual(
  JSON.stringify(orphanHeading),
  '[[0],[1,2]]',
  'Heading at end of page moves to next page with following block'
);

const oversizedFirst = paginateByOffsets(
  [
    { index: 0, top: 0, bottom: 250, keepWithNext: false },
    { index: 1, top: 260, bottom: 300, keepWithNext: false },
  ],
  100
);
assertEqual(
  JSON.stringify(oversizedFirst),
  '[[0],[1]]',
  'Oversized single block stays on its page and pushes next block to new page'
);

assert(HEADING_KEEP_WITH_NEXT_TYPES.has('scene'), 'Scene headings stay attached to next block');

print(`ALL_TESTS_PASSED: ${passed} assertions passed, ${failed} failed.`);
