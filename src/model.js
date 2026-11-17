import { ELEMENT_MAP, formatTextForElement, getElementDef } from './elements.js';

let idCounter = 1;
export function generateId(prefix = 'blk') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function createBlock(type = 'action', text = '', opts = {}) {
  const validType = ELEMENT_MAP[type] ? type : 'action';
  return {
    id: opts.id || generateId('b'),
    type: validType,
    text: String(text ?? ''),
    dual: Boolean(opts.dual),
  };
}

export function createDefaultTitlePage() {
  return {
    title: 'UNTITLED SCRIPT',
    credit: 'Written by',
    author: '',
    source: '',
    draftDate: '',
    contact: '',
    copyright: '',
  };
}

export function createEmptyDocument() {
  return {
    version: 1,
    titlePage: createDefaultTitlePage(),
    blocks: [createBlock('scene', '')],
    updatedAt: new Date().toISOString(),
  };
}

export function createSampleDocument() {
  return {
    version: 1,
    titlePage: {
      title: 'THE COFFEE SHOP HEIST',
      credit: 'Written by',
      author: 'ScriptSolo Writer',
      source: '',
      draftDate: 'Draft 1',
      contact: '',
      copyright: '',
    },
    blocks: [
      createBlock('sequence', 'SEQUENCE 1: THE SETUP'),
      createBlock('new_act', 'ACT ONE'),
      createBlock('outline', 'Maya and Leo debate whether the espresso machine is actually a decoy.'),
      createBlock('scene', 'INT. CORNER ROASTERS - DAY'),
      createBlock('action', 'Steam hisses from an oversized brass espresso machine. MAYA (30s, trench coat) studies the blueprints spread across a sticky table.'),
      createBlock('note', 'Keep the pacing snappy here—Maya should sound over-prepared.'),
      createBlock('shot', 'CLOSE ON THE BLUEPRINTS'),
      createBlock('action', 'A red circle surrounds the pastry display case.'),
      createBlock('character', 'MAYA'),
      createBlock('parenthetical', '(whispering)'),
      createBlock('dialogue', 'At precisely 9:04, the oat milk delivery blocks the security camera.'),
      createBlock('character', 'LEO'),
      createBlock('dialogue', 'You planned a heist around oat milk?'),
      createBlock('character', 'MAYA', { dual: false }),
      createBlock('dialogue', 'I planned around predictability.', { dual: false }),
      createBlock('character', 'LEO', { dual: true }),
      createBlock('dialogue', 'Wait—that actually makes sense.', { dual: true }),
      createBlock('transition', 'SMASH CUT TO:'),
      createBlock('end_act', 'END OF ACT ONE'),
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function cloneDocument(doc) {
  return {
    version: doc.version || 1,
    titlePage: { ...createDefaultTitlePage(), ...(doc.titlePage || {}) },
    blocks: (doc.blocks || []).map((b) => ({
      id: b.id,
      type: b.type,
      text: b.text,
      dual: Boolean(b.dual),
    })),
    updatedAt: doc.updatedAt || new Date().toISOString(),
  };
}

const DIALOGUE_TURN_TYPES = new Set(['character', 'parenthetical', 'dialogue']);

export function isDialogueTurnType(type) {
  return DIALOGUE_TURN_TYPES.has(type);
}

/**
 * Finds the start and end indices (inclusive) of the speaking turn
 * containing blockIndex, or null if blockIndex is not part of a speaking turn.
 */
export function getSpeakingTurnRange(blocks, blockIndex) {
  if (blockIndex < 0 || blockIndex >= blocks.length) return null;
  const block = blocks[blockIndex];
  if (!isDialogueTurnType(block.type)) return null;

  let start = blockIndex;
  while (start > 0 && blocks[start].type !== 'character') {
    const prevType = blocks[start - 1].type;
    if (!isDialogueTurnType(prevType)) break;
    start -= 1;
  }

  let end = blockIndex;
  while (end + 1 < blocks.length) {
    const nextType = blocks[end + 1].type;
    if (nextType === 'parenthetical' || nextType === 'dialogue') {
      end += 1;
    } else {
      break;
    }
  }

  return { start, end };
}

/**
 * Applies a formatting element type (or toggles Dual Dialogue) to a range of blocks.
 * Returns { blocks, changed, focusIndex, caretPos }.
 */
export function applyFormatToBlocks(blocks, startIndex, endIndex, targetType) {
  const nextBlocks = blocks.map((b) => ({ ...b }));
  const lo = Math.max(0, Math.min(startIndex, endIndex));
  const hi = Math.min(nextBlocks.length - 1, Math.max(startIndex, endIndex));

  if (targetType === 'dual') {
    const turn = getSpeakingTurnRange(nextBlocks, lo);
    if (!turn) {
      return { blocks: nextBlocks, changed: false, focusIndex: lo };
    }
    const newDual = !nextBlocks[turn.start].dual;
    for (let i = turn.start; i <= turn.end; i += 1) {
      nextBlocks[i].dual = newDual;
    }
    return { blocks: nextBlocks, changed: true, focusIndex: lo };
  }

  if (!ELEMENT_MAP[targetType]) {
    return { blocks: nextBlocks, changed: false, focusIndex: lo };
  }

  let caretPos = null;
  for (let i = lo; i <= hi; i += 1) {
    const prev = nextBlocks[i];
    const wasParens = prev.type === 'parenthetical';
    const isParens = targetType === 'parenthetical';
    const formattedText = formatTextForElement(prev.text, targetType, {
      wrapParens: isParens,
      unwrapParens: wasParens && !isParens,
    });
    const keepDual = isDialogueTurnType(targetType) ? prev.dual : false;
    nextBlocks[i] = {
      ...prev,
      type: targetType,
      text: formattedText,
      dual: keepDual,
    };
    if (i === lo && isParens && formattedText === '()') {
      caretPos = 1;
    } else if (i === lo && wasParens && !isParens && formattedText === '') {
      caretPos = 0;
    }
  }

  return { blocks: nextBlocks, changed: true, focusIndex: lo, caretPos };
}

/**
 * Splits a block on Enter and applies WriterSolo smart next-element transitions.
 * If the current block is empty and non-action (e.g. Character/Dialogue/Scene),
 * pressing Enter resets/toggles it back to 'action' (or 'dialogue' if parenthetical)
 * just like WriterSolo / Final Draft.
 */
export function splitBlockOnEnter(blocks, index, offset) {
  const nextBlocks = blocks.map((b) => ({ ...b }));
  const cur = nextBlocks[index];
  if (!cur) return { blocks: nextBlocks, focusIndex: 0, caretPos: 0 };

  const safeOffset = Math.max(0, Math.min(offset, cur.text.length));
  const before = cur.text.slice(0, safeOffset);
  const after = cur.text.slice(safeOffset);

  const isEffectivelyEmpty =
    cur.text.trim() === '' ||
    (cur.type === 'parenthetical' && cur.text.trim() === '()');

  // If line is completely empty and not action/text, pressing Enter converts it to Action (or Dialogue from Parenthetical)
  if (isEffectivelyEmpty && cur.type !== 'action' && cur.type !== 'text') {
    const fallbackType = cur.type === 'parenthetical' ? 'dialogue' : 'action';
    nextBlocks[index] = { ...cur, type: fallbackType, text: '', dual: false };
    return { blocks: nextBlocks, focusIndex: index, caretPos: 0 };
  }

  const def = getElementDef(cur.type);
  const nextType = after.length > 0 ? cur.type : def.nextOnEnter;

  nextBlocks[index] = {
    ...cur,
    text: formatTextForElement(before, cur.type),
  };

  const inheritDual =
    cur.dual && (nextType === 'dialogue' || nextType === 'parenthetical');

  const inserted = createBlock(
    nextType,
    formatTextForElement(after, nextType, {
      wrapParens: nextType === 'parenthetical' && after.trim() === '',
    }),
    { dual: inheritDual }
  );

  nextBlocks.splice(index + 1, 0, inserted);

  const caretPos =
    nextType === 'parenthetical' && inserted.text === '()' ? 1 : 0;

  return {
    blocks: nextBlocks,
    focusIndex: index + 1,
    caretPos,
  };
}

/**
 * Merges block at `index` into `index - 1` when Backspace is pressed at caret 0.
 */
export function mergeBlockWithPrevious(blocks, index) {
  if (index <= 0 || index >= blocks.length) {
    return { blocks, focusIndex: index, caretPos: 0, merged: false };
  }
  const nextBlocks = blocks.map((b) => ({ ...b }));
  const prev = nextBlocks[index - 1];
  const cur = nextBlocks[index];
  const caretPos = prev.text.length;

  nextBlocks[index - 1] = {
    ...prev,
    text: formatTextForElement(prev.text + cur.text, prev.type),
  };
  nextBlocks.splice(index, 1);

  return {
    blocks: nextBlocks,
    focusIndex: index - 1,
    caretPos,
    merged: true,
  };
}

/**
 * Groups consecutive speaking turns into renderable items so Dual Dialogue
 * turns render side-by-side with the immediately preceding speaking turn.
 */
export function computeRenderGroups(blocks) {
  const groups = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === 'character') {
      const turnStart = i;
      let turnEnd = i;
      while (
        turnEnd + 1 < blocks.length &&
        (blocks[turnEnd + 1].type === 'parenthetical' ||
          blocks[turnEnd + 1].type === 'dialogue')
      ) {
        turnEnd += 1;
      }
      const turnBlocks = blocks.slice(turnStart, turnEnd + 1);
      const isDual = turnBlocks.some((tb) => tb.dual);

      const prevGroup = groups[groups.length - 1];
      if (isDual && prevGroup && prevGroup.kind === 'turn' && !prevGroup.isDual) {
        groups[groups.length - 1] = {
          kind: 'dual_pair',
          left: prevGroup.blocks,
          right: turnBlocks,
        };
      } else {
        groups.push({
          kind: 'turn',
          isDual,
          blocks: turnBlocks,
        });
      }
      i = turnEnd + 1;
    } else {
      groups.push({
        kind: 'single',
        block: b,
      });
      i += 1;
    }
  }

  return groups;
}

export const HEADING_KEEP_WITH_NEXT_TYPES = new Set([
  'scene',
  'shot',
  'new_act',
  'sequence',
]);

/**
 * Partitions measured render groups into pages using their vertical offsets
 * (`top`, `bottom`) while keeping heading blocks (`scene`, `shot`, `new_act`,
 * `sequence`) attached to the following content whenever possible.
 *
 * @param {Array<{index: number, top: number, bottom: number, keepWithNext?: boolean}>} items
 * @param {number} maxPageHeight
 * @returns {number[][]} Array of pages, each an array of group indices.
 */
export function paginateByOffsets(items, maxPageHeight) {
  if (!items || items.length === 0) return [[]];
  const pages = [];
  let pageStartIdx = 0;
  let pageStartTop = items[0].top;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const usedHeight = item.bottom - pageStartTop;
    const itemsOnPage = i - pageStartIdx;

    if (itemsOnPage > 0 && usedHeight > maxPageHeight + 0.5) {
      let breakIdx = i;
      let pulled = 0;
      while (
        breakIdx - 1 > pageStartIdx &&
        pulled < 2 &&
        items[breakIdx - 1].keepWithNext
      ) {
        breakIdx -= 1;
        pulled += 1;
      }

      pages.push(items.slice(pageStartIdx, breakIdx).map((it) => it.index));
      pageStartIdx = breakIdx;
      pageStartTop = items[breakIdx].top;
      if (pulled > 0) {
        i = breakIdx - 1;
      }
    }
  }

  pages.push(items.slice(pageStartIdx).map((it) => it.index));
  return pages;
}

/**
 * Extracts Outline tree, Scene list, Character list, and script statistics.
 */
export function analyzeDocument(doc) {
  const blocks = doc.blocks || [];
  const navigatorItems = [];
  const scenes = [];
  const characterCounts = new Map();
  let wordCount = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const trimmed = b.text.trim();
    if (trimmed) {
      wordCount += trimmed.split(/\s+/).length;
    }

    if (
      b.type === 'sequence' ||
      b.type === 'new_act' ||
      b.type === 'end_act' ||
      b.type === 'scene' ||
      b.type === 'outline'
    ) {
      navigatorItems.push({
        id: b.id,
        index: i,
        type: b.type,
        text: trimmed || `(${getElementDef(b.type).label})`,
        sceneNumber: b.type === 'scene' ? scenes.length + 1 : null,
      });
    }

    if (b.type === 'scene') {
      scenes.push({
        id: b.id,
        index: i,
        number: scenes.length + 1,
        text: trimmed || 'UNTITLED SCENE',
      });
    }

    if (b.type === 'character' && trimmed) {
      const cleanName = trimmed.replace(/\s*\([^)]*\)\s*$/, '').trim();
      if (cleanName) {
        characterCounts.set(cleanName, (characterCounts.get(cleanName) || 0) + 1);
      }
    }
  }

  const characters = Array.from(characterCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, lines]) => ({ name, lines }));

  // Screenplay heuristic: ~52 visual lines per page
  let visualLines = 0;
  for (const b of blocks) {
    const len = b.text.length;
    const charsPerLine =
      b.type === 'dialogue' ? 35 : b.type === 'parenthetical' ? 24 : 58;
    const lines = Math.max(1, Math.ceil(len / charsPerLine));
    const spacing = b.type === 'scene' || b.type === 'character' ? 1 : 0;
    visualLines += lines + spacing;
  }
  const estimatedPages = Math.max(1, Math.ceil(visualLines / 52));

  return {
    navigatorItems,
    scenes,
    characters,
    stats: {
      blocks: blocks.length,
      scenes: scenes.length,
      words: wordCount,
      estimatedPages,
    },
  };
}

/**
 * Pure Undo / Redo stack manager.
 */
export function createHistoryManager(initialDoc, maxEntries = 150) {
  let past = [];
  let present = {
    doc: cloneDocument(initialDoc),
    selection: { index: 0, offset: 0 },
  };
  let future = [];

  return {
    getState() {
      return present;
    },
    canUndo() {
      return past.length > 0;
    },
    canRedo() {
      return future.length > 0;
    },
    push(doc, selection = { index: 0, offset: 0 }) {
      past.push(present);
      if (past.length > maxEntries) {
        past = past.slice(past.length - maxEntries);
      }
      present = {
        doc: cloneDocument(doc),
        selection: { ...selection },
      };
      future = [];
      return present;
    },
    replacePresent(doc, selection) {
      present = {
        doc: cloneDocument(doc),
        selection: selection ? { ...selection } : present.selection,
      };
      return present;
    },
    undo() {
      if (past.length === 0) return null;
      future.unshift(present);
      present = past.pop();
      return present;
    },
    redo() {
      if (future.length === 0) return null;
      past.push(present);
      present = future.shift();
      return present;
    },
    reset(doc) {
      past = [];
      future = [];
      present = {
        doc: cloneDocument(doc),
        selection: { index: 0, offset: 0 },
      };
      return present;
    },
  };
}
