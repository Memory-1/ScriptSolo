import {
  APP_COMMANDS,
  ELEMENT_MAP,
  ELEMENT_TYPES,
  SCENE_PREFIX_SUGGESTIONS,
  SCENE_TIME_SUGGESTIONS,
  TRANSITION_SUGGESTIONS,
  formatTextForElement,
  getElementDef,
  isUpperCaseElement,
} from './elements.js';
import {
  bindingFromEvent,
  detectIsMac,
  findConflicts,
  findMatchingAction,
  formatShortcut,
  getDefaultShortcuts,
  loadShortcuts,
  saveShortcuts,
} from './shortcuts.js';
import {
  HEADING_KEEP_WITH_NEXT_TYPES,
  analyzeDocument,
  applyFormatToBlocks,
  computeRenderGroups,
  createEmptyDocument,
  createHistoryManager,
  createSampleDocument,
  mergeBlockWithPrevious,
  paginateByOffsets,
  splitBlockOnEnter,
} from './model.js';
import {
  importDocumentByFilename,
  serializeFdx,
  serializeFountain,
  serializePlainText,
  serializeScriptJson,
} from './formats.js';

const DOC_STORAGE_KEY = 'scriptsolo_autosave_v1';
const THEME_STORAGE_KEY = 'scriptsolo_theme_v1';

const isMac = detectIsMac();

/* ============================================================================
 * Application State
 * ========================================================================== */
const state = {
  doc: loadSavedDocument(),
  shortcuts: loadShortcuts(),
  activeIndex: 0,
  pageCount: 1,
  maxContentHeight: 0,
  dirty: false,
  fileHandle: null,
  filePath: null,
  fileName: null,
  sidebarTab: 'outline',
  printIncludeNotes: false,
  recordingActionId: null,
  autocomplete: {
    open: false,
    items: [],
    selectedIndex: 0,
    blockIndex: -1,
  },
};

const history = createHistoryManager(state.doc);

/* ============================================================================
 * DOM References
 * ========================================================================== */
const els = {
  ribbon: document.getElementById('format-ribbon'),
  canvasWrap: document.getElementById('canvas-wrap'),
  scriptBlocks: document.getElementById('script-blocks'),
  printTitlePage: document.getElementById('print-title-page'),
  sidebarContent: document.getElementById('sidebar-content'),
  docTitleInput: document.getElementById('doc-title-input'),
  saveBadge: document.getElementById('save-badge'),
  statusElement: document.getElementById('status-element'),
  statusDual: document.getElementById('status-dual'),
  statusScenes: document.getElementById('status-scenes'),
  statusPages: document.getElementById('status-pages'),
  statusWords: document.getElementById('status-words'),
  hiddenFileInput: document.getElementById('hidden-file-input'),
  autocompleteMenu: document.getElementById('autocomplete-menu'),
  shortcutsModal: document.getElementById('shortcuts-modal'),
  shortcutsList: document.getElementById('shortcuts-list'),
  shortcutSearch: document.getElementById('shortcut-search'),
  shortcutFeedback: document.getElementById('shortcut-feedback'),
  titlePageModal: document.getElementById('titlepage-modal'),
  findBar: document.getElementById('find-bar'),
  findInput: document.getElementById('find-input'),
  replaceInput: document.getElementById('replace-input'),
  findCase: document.getElementById('find-case'),
  findStatus: document.getElementById('find-status'),
  toast: document.getElementById('toast'),
};

let autosaveTimer = null;
let typingCommitTimer = null;
let toastTimer = null;

/* ============================================================================
 * Persistence Helpers
 * ========================================================================== */
function loadSavedDocument() {
  try {
    const raw = localStorage.getItem(DOC_STORAGE_KEY);
    if (raw) {
      return importDocumentByFilename('autosave.script.json', raw);
    }
  } catch {
    // Fallback to sample doc
  }
  return createSampleDocument();
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(DOC_STORAGE_KEY, serializeScriptJson(state.doc));
    } catch {
      // Ignore storage quota errors
    }
  }, 350);
}

function setDirty(isDirty) {
  state.dirty = isDirty;
  if (isDirty) {
    els.saveBadge.textContent = 'Unsaved edits';
    els.saveBadge.classList.add('dirty');
  } else {
    els.saveBadge.textContent = state.fileName ? `Saved: ${state.fileName}` : 'Saved locally';
    els.saveBadge.classList.remove('dirty');
  }
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
  }, 2400);
}

/* ============================================================================
 * Caret & Selection Utilities
 * ========================================================================== */
function getBlockElement(index) {
  return els.scriptBlocks.querySelector(`.script-line[data-index="${index}"]`);
}

function getCaretOffset(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return 0;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

function setCaretOffset(el, offset) {
  if (!el) return;
  el.focus({ preventScroll: true });
  const textLen = (el.textContent || '').length;
  const clamped = Math.max(0, Math.min(offset, textLen));

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = clamped;
  let node = walker.nextNode();
  while (node) {
    const len = node.nodeValue.length;
    if (remaining <= len) {
      const range = document.createRange();
      range.setStart(node, remaining);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    remaining -= len;
    node = walker.nextNode();
  }

  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function getSelectedBlockRange() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    return { start: state.activeIndex, end: state.activeIndex };
  }
  const range = sel.getRangeAt(0);
  const startNode =
    range.startContainer.nodeType === 1
      ? range.startContainer
      : range.startContainer.parentElement;
  const endNode =
    range.endContainer.nodeType === 1
      ? range.endContainer
      : range.endContainer.parentElement;
  const startLine = startNode?.closest?.('.script-line');
  const endLine = endNode?.closest?.('.script-line');
  if (!startLine || !endLine) {
    return { start: state.activeIndex, end: state.activeIndex };
  }
  const a = Number(startLine.dataset.index);
  const b = Number(endLine.dataset.index);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

/* ============================================================================
 * Rendering: Ribbon, Canvas, Sidebar, Title Page, Stats
 * ========================================================================== */
function renderRibbon() {
  els.ribbon.innerHTML = '';
  for (const elDef of ELEMENT_TYPES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'element-pill' + (elDef.id === 'dual' ? ' dual-pill' : '');
    btn.dataset.element = elDef.id;
    btn.title = `${elDef.description} (${formatShortcut(state.shortcuts[elDef.id], isMac)})`;

    const nameSpan = document.createElement('span');
    nameSpan.textContent = elDef.shortLabel;

    const kbdSpan = document.createElement('span');
    kbdSpan.className = 'pill-shortcut';
    const scText = formatShortcut(state.shortcuts[elDef.id], isMac);
    kbdSpan.textContent = scText === 'Unassigned' ? '—' : scText;

    btn.appendChild(nameSpan);
    btn.appendChild(kbdSpan);

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault(); // keep focus in editor
      applyElementFormat(elDef.id);
    });

    els.ribbon.appendChild(btn);
  }

  // Update menu shortcut hints too
  document.querySelectorAll('[data-cmd-hint]').forEach((hintEl) => {
    const cmdId = hintEl.dataset.cmdHint;
    const sc = formatShortcut(state.shortcuts[cmdId], isMac);
    hintEl.textContent = sc === 'Unassigned' ? '' : sc;
  });
}

function getPlaceholderForType(type) {
  switch (type) {
    case 'scene':
      return 'INT. LOCATION - DAY';
    case 'character':
      return 'CHARACTER NAME';
    case 'parenthetical':
      return '(beat)';
    case 'dialogue':
      return 'Dialogue…';
    case 'transition':
      return 'CUT TO:';
    case 'shot':
      return 'CLOSE ON…';
    case 'note':
      return 'Writer note (non-printing)…';
    case 'outline':
      return 'Outline beat / synopsis…';
    case 'new_act':
      return 'ACT ONE';
    case 'end_act':
      return 'END OF ACT ONE';
    case 'sequence':
      return 'SEQUENCE 1: …';
    case 'text':
      return 'General text…';
    default:
      return 'Action or description…';
  }
}

function createLineDom(block, index) {
  const div = document.createElement('div');
  div.className = 'script-line';
  if (index === state.activeIndex) {
    div.classList.add('is-active');
  }
  div.contentEditable = 'true';
  div.spellcheck = block.type !== 'scene' && block.type !== 'character';
  div.dataset.index = String(index);
  div.dataset.id = block.id;
  div.dataset.type = block.type;
  div.dataset.tag = getElementDef(block.type).shortLabel;
  div.dataset.placeholder = getPlaceholderForType(block.type);
  div.textContent = block.text;
  return div;
}

function createPageSheet(pageNum) {
  const page = document.createElement('div');
  page.className = 'page-sheet';
  page.dataset.page = String(pageNum);

  if (pageNum > 1) {
    const numEl = document.createElement('div');
    numEl.className = 'page-number';
    numEl.textContent = `${pageNum}.`;
    page.appendChild(numEl);
  }

  const content = document.createElement('div');
  content.className = 'page-content';
  page.appendChild(content);
  return { page, content };
}

function measureMaxContentHeight(pageSheet) {
  const cs = getComputedStyle(pageSheet);
  const padTop = parseFloat(cs.paddingTop) || 0;
  const padBottom = parseFloat(cs.paddingBottom) || 0;
  const minH = parseFloat(cs.minHeight) || pageSheet.clientHeight;
  return Math.max(100, minH - padTop - padBottom);
}

function createGroupDom(group, indexById) {
  if (group.kind === 'single') {
    const idx = indexById.get(group.block.id);
    const el = createLineDom(group.block, idx);
    return {
      el,
      keepWithNext: HEADING_KEEP_WITH_NEXT_TYPES.has(group.block.type),
    };
  }
  if (group.kind === 'turn') {
    const wrap = document.createElement('div');
    wrap.className = group.isDual ? 'dual-unpaired-turn' : 'dialogue-turn';
    for (const b of group.blocks) {
      wrap.appendChild(createLineDom(b, indexById.get(b.id)));
    }
    return { el: wrap, keepWithNext: false };
  }

  const row = document.createElement('div');
  row.className = 'dual-pair-row';

  const leftCol = document.createElement('div');
  leftCol.className = 'dual-col';
  for (const b of group.left) {
    leftCol.appendChild(createLineDom(b, indexById.get(b.id)));
  }

  const rightCol = document.createElement('div');
  rightCol.className = 'dual-col';
  for (const b of group.right) {
    rightCol.appendChild(createLineDom(b, indexById.get(b.id)));
  }

  row.appendChild(leftCol);
  row.appendChild(rightCol);
  return { el: row, keepWithNext: false };
}

function ensureBlockInView(el) {
  if (!el || !els.canvasWrap) return;
  const wrap = els.canvasWrap;
  const wrapRect = wrap.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const topMargin = 80;
  const bottomMargin = 64;

  if (elRect.bottom + bottomMargin > wrapRect.bottom) {
    wrap.scrollTop += elRect.bottom + bottomMargin - wrapRect.bottom;
  } else if (elRect.top - topMargin < wrapRect.top) {
    wrap.scrollTop -= wrapRect.top - (elRect.top - topMargin);
  }
}

function updatePageStatus(estimatedPages = 1) {
  const totalPages = state.pageCount || estimatedPages;
  const activeEl = getBlockElement(state.activeIndex);
  const pageSheet = activeEl?.closest('.page-sheet');
  const curPage = pageSheet ? Number(pageSheet.dataset.page) || 1 : 1;
  els.statusPages.textContent = `Page ${curPage} of ${totalPages} (${totalPages} min)`;
}

function renderBlocks({ focusIndex = null, caretPos = null } = {}) {
  const prevScrollTop = els.canvasWrap ? els.canvasWrap.scrollTop : 0;

  const indexById = new Map();
  state.doc.blocks.forEach((b, idx) => indexById.set(b.id, idx));

  const groups = computeRenderGroups(state.doc.blocks);
  const groupDoms = groups.map((g, i) => ({
    index: i,
    ...createGroupDom(g, indexById),
  }));

  // Phase 1: Measure all groups in a single layout pass on Page 1
  els.scriptBlocks.innerHTML = '';
  const firstSheet = createPageSheet(1);
  for (const gd of groupDoms) {
    firstSheet.content.appendChild(gd.el);
  }
  els.scriptBlocks.appendChild(firstSheet.page);

  const maxContentHeight = measureMaxContentHeight(firstSheet.page);
  state.maxContentHeight = maxContentHeight;

  const metrics = groupDoms.map((gd) => ({
    index: gd.index,
    top: gd.el.offsetTop,
    bottom: gd.el.offsetTop + gd.el.offsetHeight,
    keepWithNext: gd.keepWithNext,
  }));

  const pagePartitions = paginateByOffsets(metrics, maxContentHeight);

  // Phase 2: Move partitioned groups into their respective .page-sheet elements
  const pages = [firstSheet];
  for (let p = 1; p < pagePartitions.length; p += 1) {
    const sheet = createPageSheet(p + 1);
    for (const gIdx of pagePartitions[p]) {
      sheet.content.appendChild(groupDoms[gIdx].el);
    }
    pages.push(sheet);
    els.scriptBlocks.appendChild(sheet.page);
  }

  // Phase 3: Guard against any subpixel/margin-collapse overflow on any page
  for (let p = 0; p < pages.length; p += 1) {
    const cur = pages[p];
    while (
      cur.content.children.length > 1 &&
      cur.content.scrollHeight > maxContentHeight + 0.5
    ) {
      let next = pages[p + 1];
      if (!next) {
        next = createPageSheet(pages.length + 1);
        pages.push(next);
        els.scriptBlocks.appendChild(next.page);
      }

      const moved = [];
      let pulled = 0;
      while (cur.content.children.length > 1) {
        const last = cur.content.lastElementChild;
        moved.unshift(last);
        cur.content.removeChild(last);
        const prev = cur.content.lastElementChild;
        if (
          pulled < 2 &&
          cur.content.children.length > 1 &&
          prev &&
          HEADING_KEEP_WITH_NEXT_TYPES.has(prev.dataset?.type)
        ) {
          pulled += 1;
        } else {
          break;
        }
      }
      for (let m = moved.length - 1; m >= 0; m -= 1) {
        next.content.insertBefore(moved[m], next.content.firstChild);
      }
    }
  }

  state.pageCount = pages.length;

  if (els.canvasWrap) {
    els.canvasWrap.scrollTop = prevScrollTop;
  }

  if (focusIndex !== null) {
    const safeIdx = Math.max(0, Math.min(focusIndex, state.doc.blocks.length - 1));
    state.activeIndex = safeIdx;
    const target = getBlockElement(safeIdx);
    if (target) {
      setCaretOffset(target, caretPos ?? 0);
      ensureBlockInView(target);
    }
  }

  updateActiveIndicators();
  renderSidebarAndStats();
  renderPrintTitlePage();
}

function updateActiveIndicators() {
  const activeBlock = state.doc.blocks[state.activeIndex] || state.doc.blocks[0];
  if (!activeBlock) return;

  els.scriptBlocks.querySelectorAll('.script-line.is-active').forEach((node) => {
    node.classList.remove('is-active');
  });
  const activeEl = getBlockElement(state.activeIndex);
  if (activeEl) {
    activeEl.classList.add('is-active');
  }

  // Update ribbon highlight
  els.ribbon.querySelectorAll('.element-pill').forEach((pill) => {
    const elId = pill.dataset.element;
    if (elId === 'dual') {
      pill.classList.toggle('active', Boolean(activeBlock.dual));
    } else {
      pill.classList.toggle('active', activeBlock.type === elId);
    }
  });

  const def = getElementDef(activeBlock.type);
  els.statusElement.innerHTML = `Element: <strong>${def.label}</strong>`;
  els.statusDual.style.display = activeBlock.dual ? 'inline' : 'none';
  updatePageStatus();
}

function renderSidebarAndStats() {
  const analysis = analyzeDocument(state.doc);
  const { navigatorItems, characters, stats } = analysis;

  els.statusScenes.textContent = `${stats.scenes} ${stats.scenes === 1 ? 'scene' : 'scenes'}`;
  updatePageStatus(stats.estimatedPages);
  els.statusWords.textContent = `${stats.words} words`;

  els.sidebarContent.innerHTML = '';

  if (state.sidebarTab === 'outline') {
    if (navigatorItems.length === 0) {
      const empty = document.createElement('p');
      empty.style.cssText = 'font-size:12px;opacity:0.65;padding:8px;';
      empty.textContent =
        'Add Scene Headings, Sequences, Acts, or Outline beats to populate the navigator.';
      els.sidebarContent.appendChild(empty);
      return;
    }

    for (const item of navigatorItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nav-item type-${item.type}`;
      if (item.index === state.activeIndex) btn.classList.add('active');

      const badge = document.createElement('span');
      badge.className = 'nav-badge';
      if (item.type === 'scene') badge.textContent = String(item.sceneNumber);
      else if (item.type === 'sequence') badge.textContent = 'SEQ';
      else if (item.type === 'new_act' || item.type === 'end_act') badge.textContent = 'ACT';
      else badge.textContent = '•';

      const label = document.createElement('span');
      label.textContent = item.text;

      btn.appendChild(badge);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        state.activeIndex = item.index;
        const target = getBlockElement(item.index);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setCaretOffset(target, target.textContent.length);
          updateActiveIndicators();
        }
      });

      els.sidebarContent.appendChild(btn);
    }
  } else {
    if (characters.length === 0) {
      const empty = document.createElement('p');
      empty.style.cssText = 'font-size:12px;opacity:0.65;padding:8px;';
      empty.textContent = 'Character cues will appear here automatically as you write.';
      els.sidebarContent.appendChild(empty);
      return;
    }

    for (const ch of characters) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item';

      const badge = document.createElement('span');
      badge.className = 'nav-badge';
      badge.textContent = String(ch.lines);

      const label = document.createElement('span');
      label.textContent = ch.name;

      btn.appendChild(badge);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        // Jump to next occurrence of this character
        const blocks = state.doc.blocks;
        const foundIdx = blocks.findIndex(
          (b, i) =>
            i > state.activeIndex &&
            b.type === 'character' &&
            b.text.toUpperCase().startsWith(ch.name)
        );
        const fallbackIdx =
          foundIdx !== -1
            ? foundIdx
            : blocks.findIndex(
                (b) => b.type === 'character' && b.text.toUpperCase().startsWith(ch.name)
              );
        if (fallbackIdx !== -1) {
          state.activeIndex = fallbackIdx;
          const target = getBlockElement(fallbackIdx);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setCaretOffset(target, target.textContent.length);
            updateActiveIndicators();
          }
        }
      });
      els.sidebarContent.appendChild(btn);
    }
  }
}

function renderPrintTitlePage() {
  const tp = state.doc.titlePage || {};
  els.docTitleInput.value = tp.title || 'UNTITLED SCRIPT';

  const hasContent = Boolean((tp.title || '').trim() || (tp.author || '').trim());
  els.printTitlePage.classList.toggle('has-title', hasContent);
  els.printTitlePage.innerHTML = '';

  if (!hasContent) return;

  const titleDiv = document.createElement('div');
  titleDiv.className = 'print-tp-title';
  titleDiv.textContent = tp.title || 'UNTITLED SCRIPT';
  els.printTitlePage.appendChild(titleDiv);

  if (tp.credit) {
    const c = document.createElement('div');
    c.textContent = tp.credit;
    c.style.marginBottom = '0.8em';
    els.printTitlePage.appendChild(c);
  }
  if (tp.author) {
    const a = document.createElement('div');
    a.textContent = tp.author;
    a.style.marginBottom = '0.8em';
    els.printTitlePage.appendChild(a);
  }
  if (tp.source) {
    const s = document.createElement('div');
    s.textContent = tp.source;
    els.printTitlePage.appendChild(s);
  }

  const metaItems = [tp.draftDate, tp.contact, tp.copyright].filter(Boolean);
  if (metaItems.length > 0) {
    const metaDiv = document.createElement('div');
    metaDiv.className = 'print-tp-meta';
    for (const m of metaItems) {
      const line = document.createElement('div');
      line.textContent = m;
      metaDiv.appendChild(line);
    }
    els.printTitlePage.appendChild(metaDiv);
  }
}

/* ============================================================================
 * Editing Operations & History
 * ========================================================================== */
function commitHistory(focusIndex = state.activeIndex, offset = 0) {
  clearTimeout(typingCommitTimer);
  history.push(state.doc, { index: focusIndex, offset });
  setDirty(true);
  scheduleAutosave();
}

function scheduleTypingHistoryCommit() {
  clearTimeout(typingCommitTimer);
  setDirty(true);
  scheduleAutosave();
  typingCommitTimer = setTimeout(() => {
    const el = getBlockElement(state.activeIndex);
    const offset = el ? getCaretOffset(el) : 0;
    history.push(state.doc, { index: state.activeIndex, offset });
  }, 550);
}

function applyElementFormat(targetType) {
  hideAutocomplete();
  const range = getSelectedBlockRange();
  const activeEl = getBlockElement(state.activeIndex);
  const currentOffset = activeEl ? getCaretOffset(activeEl) : 0;
  if (activeEl && state.doc.blocks[state.activeIndex]) {
    state.doc.blocks[state.activeIndex].text = activeEl.textContent || '';
  }

  const res = applyFormatToBlocks(
    state.doc.blocks,
    range.start,
    range.end,
    targetType
  );

  if (!res.changed) {
    if (targetType === 'dual') {
      showToast('Place cursor on a Character, Parenthetical, or Dialogue line to toggle Dual Dialogue.');
    }
    return;
  }

  state.doc.blocks = res.blocks;
  const focusIdx = res.focusIndex ?? state.activeIndex;
  const targetLen = (state.doc.blocks[focusIdx]?.text || '').length;
  const rawCaret =
    res.caretPos !== null && res.caretPos !== undefined ? res.caretPos : currentOffset;
  const nextCaret = Math.max(0, Math.min(rawCaret, targetLen));

  commitHistory(focusIdx, nextCaret);
  renderBlocks({ focusIndex: focusIdx, caretPos: nextCaret });
}

function performUndo() {
  const prev = history.undo();
  if (!prev) {
    showToast('Nothing to undo');
    return;
  }
  state.doc = prev.doc;
  const idx = prev.selection?.index ?? 0;
  const off = prev.selection?.offset ?? 0;
  setDirty(true);
  scheduleAutosave();
  renderBlocks({ focusIndex: idx, caretPos: off });
}

function performRedo() {
  const next = history.redo();
  if (!next) {
    showToast('Nothing to redo');
    return;
  }
  state.doc = next.doc;
  const idx = next.selection?.index ?? 0;
  const off = next.selection?.offset ?? 0;
  setDirty(true);
  scheduleAutosave();
  renderBlocks({ focusIndex: idx, caretPos: off });
}

/* ============================================================================
 * Autocomplete (Characters, Scene Headings, Transitions)
 * ========================================================================== */
function getAutocompleteSuggestions(block, index) {
  const raw = block.text || '';
  const upper = raw.toUpperCase();

  if (block.type === 'character') {
    const seen = new Set();
    for (let i = 0; i < state.doc.blocks.length; i += 1) {
      if (i === index) continue;
      const b = state.doc.blocks[i];
      if (b.type === 'character' && b.text.trim()) {
        seen.add(b.text.trim().toUpperCase());
      }
    }
    const candidates = Array.from(seen).filter(
      (name) => name !== upper && (upper === '' || name.startsWith(upper))
    );
    return candidates.slice(0, 8);
  }

  if (block.type === 'scene') {
    if (upper === '' || !/^(INT\.|EXT\.|INT\.\/EXT\.|EXT\.\/INT\.|I\/E)/i.test(upper)) {
      return SCENE_PREFIX_SUGGESTIONS.filter((p) => p.startsWith(upper));
    }
    if (upper.endsWith(' - ') || upper.endsWith('-')) {
      const prefix = upper.replace(/-\s*$/, '- ');
      return SCENE_TIME_SUGGESTIONS.map((t) => `${prefix}${t}`);
    }
    // Suggest matching previously used scene headings
    const prevScenes = new Set();
    for (let i = 0; i < state.doc.blocks.length; i += 1) {
      if (i === index) continue;
      const b = state.doc.blocks[i];
      if (b.type === 'scene' && b.text.trim()) {
        prevScenes.add(b.text.trim().toUpperCase());
      }
    }
    return Array.from(prevScenes)
      .filter((s) => s !== upper && s.startsWith(upper))
      .slice(0, 6);
  }

  if (block.type === 'transition') {
    return TRANSITION_SUGGESTIONS.filter(
      (t) => t !== upper && (upper === '' || t.startsWith(upper))
    ).slice(0, 7);
  }

  return [];
}

function updateAutocompleteForActiveBlock() {
  const block = state.doc.blocks[state.activeIndex];
  const el = getBlockElement(state.activeIndex);
  if (!block || !el) {
    hideAutocomplete();
    return;
  }

  const items = getAutocompleteSuggestions(block, state.activeIndex);
  if (items.length === 0) {
    hideAutocomplete();
    return;
  }

  state.autocomplete = {
    open: true,
    items,
    selectedIndex: 0,
    blockIndex: state.activeIndex,
  };

  els.autocompleteMenu.innerHTML = '';
  items.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ac-item' + (idx === 0 ? ' active' : '');
    btn.textContent = item;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      acceptAutocomplete(idx);
    });
    els.autocompleteMenu.appendChild(btn);
  });

  const rect = el.getBoundingClientRect();
  els.autocompleteMenu.style.left = `${Math.min(rect.left, window.innerWidth - 240)}px`;
  els.autocompleteMenu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 230)}px`;
  els.autocompleteMenu.classList.add('open');
}

function hideAutocomplete() {
  state.autocomplete.open = false;
  els.autocompleteMenu.classList.remove('open');
}

function acceptAutocomplete(itemIdx = state.autocomplete.selectedIndex) {
  if (!state.autocomplete.open) return false;
  const chosen = state.autocomplete.items[itemIdx];
  const idx = state.autocomplete.blockIndex;
  const block = state.doc.blocks[idx];
  const el = getBlockElement(idx);
  if (!chosen || !block || !el) {
    hideAutocomplete();
    return false;
  }

  block.text = chosen;
  el.textContent = chosen;
  hideAutocomplete();
  setCaretOffset(el, chosen.length);
  commitHistory(idx, chosen.length);
  renderSidebarAndStats();
  return true;
}

/* ============================================================================
 * Editor DOM Events (Delegated on #script-blocks)
 * ========================================================================== */
els.scriptBlocks.addEventListener('focusin', (e) => {
  const line = e.target.closest('.script-line');
  if (!line) return;
  const idx = Number(line.dataset.index);
  if (!Number.isNaN(idx)) {
    state.activeIndex = idx;
    updateActiveIndicators();
  }
});

function needsRepaginate(line) {
  const pageContent = line.closest('.page-content');
  const pageSheet = line.closest('.page-sheet');
  if (!pageContent || !pageSheet || !state.maxContentHeight) return false;

  if (
    pageContent.children.length > 1 &&
    pageContent.scrollHeight > state.maxContentHeight + 0.5
  ) {
    return true;
  }

  const nextPage = pageSheet.nextElementSibling;
  const nextFirst = nextPage?.querySelector('.page-content')?.firstElementChild;
  if (nextFirst) {
    let requiredHeight = nextFirst.offsetHeight;
    if (
      HEADING_KEEP_WITH_NEXT_TYPES.has(nextFirst.dataset?.type) &&
      nextFirst.nextElementSibling
    ) {
      requiredHeight += nextFirst.nextElementSibling.offsetHeight + 12;
    }
    if (pageContent.scrollHeight + requiredHeight + 24 <= state.maxContentHeight) {
      return true;
    }
  }

  const prevPage = pageSheet.previousElementSibling;
  const prevContent = prevPage?.querySelector('.page-content');
  const activeGroupEl = line.closest('.page-content > *');
  if (
    prevContent &&
    activeGroupEl &&
    activeGroupEl === pageContent.firstElementChild
  ) {
    let requiredHeight = activeGroupEl.offsetHeight;
    if (
      HEADING_KEEP_WITH_NEXT_TYPES.has(activeGroupEl.dataset?.type) &&
      activeGroupEl.nextElementSibling
    ) {
      requiredHeight += activeGroupEl.nextElementSibling.offsetHeight + 12;
    }
    if (prevContent.scrollHeight + requiredHeight + 24 <= state.maxContentHeight) {
      return true;
    }
  }

  return false;
}

function handleLineInputUpdate(line, isComposing = false) {
  const idx = Number(line.dataset.index);
  const block = state.doc.blocks[idx];
  if (!block) return;

  // Strip stray newlines if pasted/inserted inside a single block
  const rawText = (line.textContent || '').replace(/\r?\n/g, ' ');
  if (rawText !== line.textContent) {
    const pos = getCaretOffset(line);
    line.textContent = rawText;
    setCaretOffset(line, pos);
  }

  block.text = isUpperCaseElement(block.type) ? rawText.toUpperCase() : rawText;
  scheduleTypingHistoryCommit();
  renderSidebarAndStats();
  updateAutocompleteForActiveBlock();

  if (!isComposing && needsRepaginate(line)) {
    const caret = getCaretOffset(line);
    renderBlocks({ focusIndex: idx, caretPos: caret });
    updateAutocompleteForActiveBlock();
  }
}

els.scriptBlocks.addEventListener('input', (e) => {
  const line = e.target.closest('.script-line');
  if (!line) return;
  handleLineInputUpdate(line, Boolean(e.isComposing));
});

els.scriptBlocks.addEventListener('compositionend', (e) => {
  const line = e.target.closest('.script-line');
  if (!line) return;
  handleLineInputUpdate(line, false);
});

els.scriptBlocks.addEventListener('click', (e) => {
  if (e.target.closest('.script-line')) return;
  const sheet = e.target.closest('.page-sheet');
  if (!sheet) return;
  const lines = sheet.querySelectorAll('.script-line');
  const lastLine = lines[lines.length - 1];
  if (lastLine) {
    const idx = Number(lastLine.dataset.index);
    if (!Number.isNaN(idx)) {
      state.activeIndex = idx;
      setCaretOffset(lastLine, (lastLine.textContent || '').length);
      updateActiveIndicators();
    }
  }
});

els.scriptBlocks.addEventListener('paste', (e) => {
  const line = e.target.closest('.script-line');
  if (!line) return;
  const pasted = e.clipboardData?.getData('text/plain');
  if (!pasted) return;
  e.preventDefault();

  const lines = pasted.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length === 1) {
    document.execCommand('insertText', false, lines[0]);
    return;
  }

  // Multi-line paste: import/parse pasted Fountain/text lines cleanly
  const idx = Number(line.dataset.index);
  const imported = importDocumentByFilename('paste.fountain', pasted);
  const insertedBlocks = imported.blocks;
  if (insertedBlocks.length > 0) {
    const cur = state.doc.blocks[idx];
    const cleanInsert =
      cur && cur.text.trim() === ''
        ? (state.doc.blocks.splice(idx, 1, ...insertedBlocks), idx + insertedBlocks.length - 1)
        : (state.doc.blocks.splice(idx + 1, 0, ...insertedBlocks), idx + insertedBlocks.length);
    commitHistory(cleanInsert, 0);
    renderBlocks({
      focusIndex: cleanInsert,
      caretPos: state.doc.blocks[cleanInsert].text.length,
    });
  }
});

els.scriptBlocks.addEventListener('keydown', (e) => {
  const line = e.target.closest('.script-line');
  if (!line) return;
  const idx = Number(line.dataset.index);
  const block = state.doc.blocks[idx];
  if (!block) return;

  // Autocomplete navigation when open
  if (state.autocomplete.open) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.autocomplete.selectedIndex =
        (state.autocomplete.selectedIndex + 1) % state.autocomplete.items.length;
      refreshAutocompleteHighlight();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.autocomplete.selectedIndex =
        (state.autocomplete.selectedIndex - 1 + state.autocomplete.items.length) %
        state.autocomplete.items.length;
      refreshAutocompleteHighlight();
      return;
    }
    if (e.key === 'Tab' || e.key === 'Enter') {
      e.preventDefault();
      acceptAutocomplete();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      hideAutocomplete();
      return;
    }
  }

  // Enter: split block with smart WriterSolo next element
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    const offset = getCaretOffset(line);
    // Sync current text before split
    block.text = formatTextForElement(line.textContent || '', block.type);
    const res = splitBlockOnEnter(state.doc.blocks, idx, offset);
    state.doc.blocks = res.blocks;
    commitHistory(res.focusIndex, res.caretPos);
    renderBlocks({ focusIndex: res.focusIndex, caretPos: res.caretPos });
    return;
  }

  // Tab: WriterSolo quick cycle to next element type
  if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    if (e.shiftKey) {
      const order = ['action', 'character', 'parenthetical', 'dialogue', 'scene', 'transition'];
      const pos = order.indexOf(block.type);
      const prevType = order[(pos - 1 + order.length) % order.length];
      applyElementFormat(prevType);
    } else {
      const def = getElementDef(block.type);
      applyElementFormat(def.tabTarget || 'action');
    }
    return;
  }

  // Backspace at start of block: merge with previous block
  if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const sel = window.getSelection();
    if (sel && sel.isCollapsed && getCaretOffset(line) === 0 && idx > 0) {
      e.preventDefault();
      block.text = line.textContent || '';
      const res = mergeBlockWithPrevious(state.doc.blocks, idx);
      if (res.merged) {
        state.doc.blocks = res.blocks;
        commitHistory(res.focusIndex, res.caretPos);
        renderBlocks({ focusIndex: res.focusIndex, caretPos: res.caretPos });
      }
      return;
    }
  }

  // ArrowUp / ArrowDown across blocks
  if (e.key === 'ArrowUp' && !e.shiftKey && idx > 0) {
    const offset = getCaretOffset(line);
    const textBeforeCaret = (line.textContent || '').slice(0, offset);
    // Move to previous block if near the first visual line
    if (offset === 0 || !textBeforeCaret.includes(' ') || isCaretOnEdgeLine(line, 'top')) {
      e.preventDefault();
      const prevEl = getBlockElement(idx - 1);
      if (prevEl) {
        state.activeIndex = idx - 1;
        setCaretOffset(prevEl, Math.min(offset, prevEl.textContent.length));
        ensureBlockInView(prevEl);
        updateActiveIndicators();
      }
    }
  } else if (e.key === 'ArrowDown' && !e.shiftKey && idx + 1 < state.doc.blocks.length) {
    const offset = getCaretOffset(line);
    const totalLen = (line.textContent || '').length;
    if (offset === totalLen || isCaretOnEdgeLine(line, 'bottom')) {
      e.preventDefault();
      const nextEl = getBlockElement(idx + 1);
      if (nextEl) {
        state.activeIndex = idx + 1;
        setCaretOffset(nextEl, Math.min(offset, nextEl.textContent.length));
        ensureBlockInView(nextEl);
        updateActiveIndicators();
      }
    }
  }
});

function isCaretOnEdgeLine(el, edge) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const caretRect = sel.getRangeAt(0).getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  if (!caretRect.height) return true;
  if (edge === 'top') return caretRect.top - elRect.top < 14;
  return elRect.bottom - caretRect.bottom < 14;
}

function refreshAutocompleteHighlight() {
  const btns = els.autocompleteMenu.querySelectorAll('.ac-item');
  btns.forEach((b, i) => {
    b.classList.toggle('active', i === state.autocomplete.selectedIndex);
  });
}

/* ============================================================================
 * Global Keyboard Shortcuts Listener (Customizable Shortcuts + Recording)
 * ========================================================================== */
document.addEventListener('keydown', (e) => {
  // 1. If recording a custom shortcut in the modal:
  if (state.recordingActionId) {
    if (e.key === 'Escape') {
      e.preventDefault();
      state.recordingActionId = null;
      renderShortcutsModal();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const binding = bindingFromEvent(e, isMac);
    if (!binding) {
      els.shortcutFeedback.textContent =
        'Please include at least one modifier key (⌘, ⌥, or Ctrl) or use F1–F12.';
      els.shortcutFeedback.style.color = '#d94141';
      return;
    }

    const conflicts = findConflicts(state.shortcuts, state.recordingActionId, binding);
    if (conflicts.length > 0) {
      for (const cid of conflicts) {
        state.shortcuts[cid] = null; // Reassign cleanly and inform user
      }
      els.shortcutFeedback.textContent = `Assigned ${formatShortcut(
        binding,
        isMac
      )} (moved from conflicting action).`;
      els.shortcutFeedback.style.color = '#e0911b';
    } else {
      els.shortcutFeedback.textContent = `Assigned ${formatShortcut(binding, isMac)}.`;
      els.shortcutFeedback.style.color = '#22a06b';
    }

    state.shortcuts[state.recordingActionId] = binding;
    state.recordingActionId = null;
    saveShortcuts(state.shortcuts);
    renderRibbon();
    renderShortcutsModal();
    return;
  }

  // 2. Escape closes open modals / find bar / menus
  if (e.key === 'Escape') {
    closeDropdowns();
    if (els.shortcutsModal.classList.contains('open')) {
      els.shortcutsModal.classList.remove('open');
      return;
    }
    if (els.titlePageModal.classList.contains('open')) {
      els.titlePageModal.classList.remove('open');
      return;
    }
    if (els.findBar.classList.contains('open')) {
      els.findBar.classList.remove('open');
      return;
    }
  }

  // Skip formatting shortcuts if typing inside modal inputs/title input (except Cmd/Ctrl app commands)
  const inPlainInput =
    e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';

  const matchedAction = findMatchingAction(e, state.shortcuts, isMac);
  if (!matchedAction) return;

  if (ELEMENT_MAP[matchedAction]) {
    if (inPlainInput) return;
    e.preventDefault();
    applyElementFormat(matchedAction);
    return;
  }

  // App commands
  e.preventDefault();
  executeAppCommand(matchedAction);
});

function executeAppCommand(cmdId) {
  switch (cmdId) {
    case 'cmd_save':
      quickSaveDocument();
      break;
    case 'cmd_open':
      openImportPicker();
      break;
    case 'cmd_new':
      createNewDocument();
      break;
    case 'cmd_undo':
      performUndo();
      break;
    case 'cmd_redo':
      performRedo();
      break;
    case 'cmd_find':
      openFindBar();
      break;
    case 'cmd_print':
      window.print();
      break;
    case 'cmd_shortcuts':
      openShortcutsModal();
      break;
    default:
      break;
  }
}

/* ============================================================================
 * Import & Save / Export Workflows
 * ========================================================================== */
function buildExportPayload(ext) {
  const baseName = (state.doc.titlePage?.title || 'script')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'script';

  if (ext === 'json') {
    return {
      filename: `${baseName}.script.json`,
      mime: 'application/json',
      content: serializeScriptJson(state.doc),
    };
  }
  if (ext === 'fountain') {
    return {
      filename: `${baseName}.fountain`,
      mime: 'text/plain;charset=utf-8',
      content: serializeFountain(state.doc),
    };
  }
  if (ext === 'fdx') {
    return {
      filename: `${baseName}.fdx`,
      mime: 'application/xml;charset=utf-8',
      content: serializeFdx(state.doc),
    };
  }
  return {
    filename: `${baseName}.txt`,
    mime: 'text/plain;charset=utf-8',
    content: serializePlainText(state.doc),
  };
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function saveViaElectron({ filePath, ext, payload }) {
  const res = await window.electronAPI.saveFile({
    filePath: filePath || null,
    suggestedName: payload.filename,
    content: payload.content,
    ext,
  });
  if (res && !res.canceled) {
    state.fileHandle = null;
    state.filePath = res.filePath;
    state.fileName = res.fileName;
    setDirty(false);
    showToast(`Saved ${res.fileName}`);
  }
  return true;
}

async function quickSaveDocument() {
  // Determine format from existing fileHandle/fileName or default to .script.json
  const lower = (state.fileName || '').toLowerCase();
  const ext = lower.endsWith('.fdx')
    ? 'fdx'
    : lower.endsWith('.fountain')
    ? 'fountain'
    : lower.endsWith('.txt')
    ? 'txt'
    : 'json';

  const payload = buildExportPayload(ext);

  if (window.electronAPI?.saveFile) {
    await saveViaElectron({ filePath: state.filePath, ext, payload });
    return;
  }

  if (state.fileHandle && state.fileHandle.createWritable) {
    try {
      const writable = await state.fileHandle.createWritable();
      await writable.write(payload.content);
      await writable.close();
      setDirty(false);
      showToast(`Saved ${state.fileName}`);
      return;
    } catch {
      // Fall through to Save As picker or download
    }
  }

  await saveDocumentAs(ext);
}

async function saveDocumentAs(ext = 'json') {
  const payload = buildExportPayload(ext);

  if (window.electronAPI?.saveFile) {
    await saveViaElectron({ filePath: null, ext, payload });
    return;
  }

  if (window.showSaveFilePicker) {
    try {
      const acceptMap = {
        json: { 'application/json': ['.script.json', '.json'] },
        fountain: { 'text/plain': ['.fountain'] },
        fdx: { 'application/xml': ['.fdx'] },
        txt: { 'text/plain': ['.txt'] },
      };
      const handle = await window.showSaveFilePicker({
        suggestedName: payload.filename,
        types: [
          {
            description: 'Screenplay Document',
            accept: acceptMap[ext] || acceptMap.json,
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(payload.content);
      await writable.close();
      state.fileHandle = handle;
      state.fileName = handle.name;
      setDirty(false);
      showToast(`Saved ${handle.name}`);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      // Fallback to browser download
    }
  }

  downloadBlob(payload.filename, payload.content, payload.mime);
  state.fileName = payload.filename;
  setDirty(false);
  showToast(`Exported ${payload.filename}`);
}

async function openImportPicker() {
  if (window.electronAPI?.openFile) {
    const res = await window.electronAPI.openFile();
    if (res && !res.canceled) {
      loadImportedDocument(res.fileName, res.content, null, res.filePath);
    }
    return;
  }

  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [
          {
            description: 'Screenplay Files (.script.json, .fountain, .fdx, .txt)',
            accept: {
              'application/json': ['.json'],
              'text/plain': ['.fountain', '.txt', '.spmd'],
              'application/xml': ['.fdx'],
            },
          },
        ],
      });
      const file = await handle.getFile();
      const text = await file.text();
      loadImportedDocument(file.name, text, handle);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  els.hiddenFileInput.value = '';
  els.hiddenFileInput.click();
}

function loadImportedDocument(filename, rawText, handle = null, filePath = null) {
  try {
    const imported = importDocumentByFilename(filename, rawText);
    state.doc = imported;
    state.fileHandle = handle;
    state.filePath = filePath;
    state.fileName = filename;
    state.activeIndex = 0;
    history.reset(state.doc);
    setDirty(false);
    scheduleAutosave();
    renderBlocks({ focusIndex: 0, caretPos: 0 });
    showToast(`Imported ${filename}`);
  } catch (err) {
    showToast(`Import failed: ${err.message}`);
  }
}

els.hiddenFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  loadImportedDocument(file.name, text, null);
});

function createNewDocument() {
  if (state.dirty && !confirm('Start a new blank script? Unsaved changes will be replaced in the editor.')) {
    return;
  }
  state.doc = createEmptyDocument();
  state.fileHandle = null;
  state.filePath = null;
  state.fileName = null;
  state.activeIndex = 0;
  history.reset(state.doc);
  setDirty(false);
  scheduleAutosave();
  renderBlocks({ focusIndex: 0, caretPos: 0 });
  showToast('Created new script');
}

/* ============================================================================
 * Find & Replace
 * ========================================================================== */
function openFindBar() {
  els.findBar.classList.add('open');
  els.findInput.focus();
  els.findInput.select();
}

function findNextMatch() {
  const query = els.findInput.value;
  if (!query) return;
  const caseSensitive = els.findCase.checked;
  const needle = caseSensitive ? query : query.toLowerCase();

  const total = state.doc.blocks.length;
  for (let step = 1; step <= total; step += 1) {
    const idx = (state.activeIndex + step) % total;
    const text = state.doc.blocks[idx].text;
    const hay = caseSensitive ? text : text.toLowerCase();
    const pos = hay.indexOf(needle);
    if (pos !== -1) {
      state.activeIndex = idx;
      const el = getBlockElement(idx);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setCaretOffset(el, pos + query.length);
        updateActiveIndicators();
      }
      els.findStatus.textContent = `Line ${idx + 1}`;
      return;
    }
  }
  els.findStatus.textContent = 'No match';
}

function replaceAllMatches() {
  const query = els.findInput.value;
  const replacement = els.replaceInput.value;
  if (!query) return;
  const flags = els.findCase.checked ? 'g' : 'gi';
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, flags);

  let count = 0;
  for (const b of state.doc.blocks) {
    const matches = b.text.match(re);
    if (matches) {
      count += matches.length;
      b.text = formatTextForElement(b.text.replace(re, replacement), b.type);
    }
  }

  if (count > 0) {
    commitHistory(state.activeIndex, 0);
    renderBlocks({ focusIndex: state.activeIndex, caretPos: 0 });
  }
  els.findStatus.textContent = `Replaced ${count}`;
}

/* ============================================================================
 * Keyboard Shortcuts Customization Modal
 * ========================================================================== */
function openShortcutsModal() {
  state.recordingActionId = null;
  els.shortcutFeedback.textContent =
    'Click any shortcut button, then press your desired key combination (e.g. ⌘1, ⌥S, Ctrl+Shift+D). Press Esc to cancel recording.';
  els.shortcutFeedback.style.color = '';
  renderShortcutsModal();
  els.shortcutsModal.classList.add('open');
}

function renderShortcutsModal() {
  const filter = (els.shortcutSearch.value || '').trim().toLowerCase();
  els.shortcutsList.innerHTML = '';

  const renderSection = (title, items) => {
    const filtered = items.filter((item) => {
      if (!filter) return true;
      const haystack = [
        item.label,
        item.description,
        ...(item.aliases || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(filter);
    });

    if (filtered.length === 0) return;
    const h = document.createElement('div');
    h.className = 'shortcut-section-title';
    h.textContent = title;
    els.shortcutsList.appendChild(h);

    for (const item of filtered) {
      const row = document.createElement('div');
      row.className = 'shortcut-row';

      const info = document.createElement('div');
      info.className = 'shortcut-row-info';

      const t = document.createElement('div');
      t.className = 'shortcut-row-title';
      t.textContent = item.label;

      const d = document.createElement('div');
      d.className = 'shortcut-row-desc';
      d.textContent = item.description;

      info.appendChild(t);
      info.appendChild(d);

      const actions = document.createElement('div');
      actions.className = 'shortcut-row-actions';

      const keyBtn = document.createElement('button');
      keyBtn.type = 'button';
      const isRec = state.recordingActionId === item.id;
      keyBtn.className = 'keycap-btn' + (isRec ? ' recording' : '');
      keyBtn.textContent = isRec
        ? 'Press keys…'
        : formatShortcut(state.shortcuts[item.id], isMac);
      keyBtn.addEventListener('click', () => {
        state.recordingActionId = isRec ? null : item.id;
        renderShortcutsModal();
      });

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn-flat';
      clearBtn.textContent = 'Clear';
      clearBtn.title = 'Unbind shortcut';
      clearBtn.addEventListener('click', () => {
        state.shortcuts[item.id] = null;
        state.recordingActionId = null;
        saveShortcuts(state.shortcuts);
        renderRibbon();
        renderShortcutsModal();
      });

      actions.appendChild(keyBtn);
      actions.appendChild(clearBtn);
      row.appendChild(info);
      row.appendChild(actions);
      els.shortcutsList.appendChild(row);
    }
  };

  renderSection('Script Formatting Elements (All 14)', ELEMENT_TYPES);
  renderSection('Document & Editor Commands', APP_COMMANDS);
}

/* ============================================================================
 * Title Page Modal
 * ========================================================================== */
function openTitlePageModal() {
  const tp = state.doc.titlePage || {};
  document.getElementById('tp-title').value = tp.title || '';
  document.getElementById('tp-credit').value = tp.credit || '';
  document.getElementById('tp-author').value = tp.author || '';
  document.getElementById('tp-source').value = tp.source || '';
  document.getElementById('tp-draft').value = tp.draftDate || '';
  document.getElementById('tp-contact').value = tp.contact || '';
  document.getElementById('tp-copyright').value = tp.copyright || '';
  els.titlePageModal.classList.add('open');
}

function saveTitlePageFromModal() {
  state.doc.titlePage = {
    title: document.getElementById('tp-title').value.trim() || 'UNTITLED SCRIPT',
    credit: document.getElementById('tp-credit').value.trim(),
    author: document.getElementById('tp-author').value.trim(),
    source: document.getElementById('tp-source').value.trim(),
    draftDate: document.getElementById('tp-draft').value.trim(),
    contact: document.getElementById('tp-contact').value.trim(),
    copyright: document.getElementById('tp-copyright').value.trim(),
  };
  commitHistory(state.activeIndex, 0);
  renderPrintTitlePage();
  els.titlePageModal.classList.remove('open');
  showToast('Updated Title Page');
}

/* ============================================================================
 * Menus, Sidebar Tabs, Theme, Focus Mode Wiring
 * ========================================================================== */
function closeDropdowns() {
  document.querySelectorAll('.menu-panel.open').forEach((p) => p.classList.remove('open'));
}

function wireUI() {
  // Dropdown toggles
  const fileBtn = document.getElementById('btn-file-menu');
  const filePanel = document.getElementById('file-menu-panel');
  const editBtn = document.getElementById('btn-edit-menu');
  const editPanel = document.getElementById('edit-menu-panel');

  fileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = filePanel.classList.contains('open');
    closeDropdowns();
    if (!wasOpen) filePanel.classList.add('open');
  });

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = editPanel.classList.contains('open');
    closeDropdowns();
    if (!wasOpen) editPanel.classList.add('open');
  });

  document.addEventListener('click', () => {
    closeDropdowns();
    hideAutocomplete();
  });

  // Menu actions
  document.querySelectorAll('.menu-item[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      closeDropdowns();
      switch (action) {
        case 'new':
          createNewDocument();
          break;
        case 'sample':
          state.doc = createSampleDocument();
          state.fileHandle = null;
          state.filePath = null;
          state.fileName = null;
          history.reset(state.doc);
          setDirty(false);
          scheduleAutosave();
          renderBlocks({ focusIndex: 0, caretPos: 0 });
          showToast('Loaded sample script');
          break;
        case 'open':
          openImportPicker();
          break;
        case 'save-quick':
          quickSaveDocument();
          break;
        case 'export-json':
          saveDocumentAs('json');
          break;
        case 'export-fountain':
          saveDocumentAs('fountain');
          break;
        case 'export-fdx':
          saveDocumentAs('fdx');
          break;
        case 'export-txt':
          saveDocumentAs('txt');
          break;
        case 'title-page':
          openTitlePageModal();
          break;
        case 'print':
          window.print();
          break;
        case 'toggle-print-notes':
          state.printIncludeNotes = !state.printIncludeNotes;
          document.body.classList.toggle('print-include-notes', state.printIncludeNotes);
          document.getElementById('label-print-notes').textContent =
            (state.printIncludeNotes ? '☑' : '☐') + ' Include Notes in Print/PDF';
          break;
        case 'undo':
          performUndo();
          break;
        case 'redo':
          performRedo();
          break;
        case 'find':
          openFindBar();
          break;
        default:
          break;
      }
    });
  });

  // Topbar quick buttons
  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-collapsed');
  });
  document.getElementById('btn-open-shortcuts').addEventListener('click', openShortcutsModal);
  document.getElementById('btn-import-top').addEventListener('click', openImportPicker);
  document.getElementById('btn-save-top').addEventListener('click', quickSaveDocument);

  const themeBtn = document.getElementById('btn-theme');
  if (localStorage.getItem(THEME_STORAGE_KEY) === 'dark') {
    document.body.classList.add('theme-dark');
  }
  themeBtn.addEventListener('click', () => {
    const isDark = document.body.classList.toggle('theme-dark');
    localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  });

  const focusBtn = document.getElementById('btn-focus');
  focusBtn.addEventListener('click', () => {
    const active = document.body.classList.toggle('focus-mode');
    focusBtn.classList.toggle('active', active);
  });

  els.docTitleInput.addEventListener('change', () => {
    state.doc.titlePage.title = els.docTitleInput.value.trim() || 'UNTITLED SCRIPT';
    commitHistory(state.activeIndex, 0);
    renderPrintTitlePage();
  });

  // Sidebar tabs
  document.querySelectorAll('.sidebar-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.sidebar-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.sidebarTab = tab.dataset.tab;
      renderSidebarAndStats();
    });
  });

  // Find bar buttons
  document.getElementById('btn-find-next').addEventListener('click', findNextMatch);
  document.getElementById('btn-replace-one').addEventListener('click', () => {
    const query = els.findInput.value;
    const replacement = els.replaceInput.value;
    if (!query) return;
    const b = state.doc.blocks[state.activeIndex];
    const flags = els.findCase.checked ? '' : 'i';
    const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    if (b && re.test(b.text)) {
      b.text = formatTextForElement(b.text.replace(re, replacement), b.type);
      commitHistory(state.activeIndex, 0);
      renderBlocks({ focusIndex: state.activeIndex, caretPos: 0 });
    }
    findNextMatch();
  });
  document.getElementById('btn-replace-all').addEventListener('click', replaceAllMatches);
  document.getElementById('btn-find-close').addEventListener('click', () => {
    els.findBar.classList.remove('open');
  });
  els.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      findNextMatch();
    }
  });

  // Shortcuts Modal controls
  document.getElementById('btn-close-shortcuts').addEventListener('click', () => {
    state.recordingActionId = null;
    els.shortcutsModal.classList.remove('open');
  });
  document.getElementById('btn-done-shortcuts').addEventListener('click', () => {
    state.recordingActionId = null;
    els.shortcutsModal.classList.remove('open');
  });
  els.shortcutSearch.addEventListener('input', renderShortcutsModal);

  document.getElementById('btn-preset-writersolo').addEventListener('click', () => {
    state.shortcuts = getDefaultShortcuts('writersolo');
    state.recordingActionId = null;
    saveShortcuts(state.shortcuts);
    renderRibbon();
    renderShortcutsModal();
    showToast('Applied WriterSolo shortcut preset');
  });
  document.getElementById('btn-preset-numeric').addEventListener('click', () => {
    state.shortcuts = getDefaultShortcuts('numeric');
    state.recordingActionId = null;
    saveShortcuts(state.shortcuts);
    renderRibbon();
    renderShortcutsModal();
    showToast('Applied Numeric shortcut preset');
  });
  document.getElementById('btn-reset-shortcuts').addEventListener('click', () => {
    state.shortcuts = getDefaultShortcuts('writersolo');
    state.recordingActionId = null;
    saveShortcuts(state.shortcuts);
    renderRibbon();
    renderShortcutsModal();
    showToast('Reset shortcuts to defaults');
  });

  // Title Page Modal controls
  document.getElementById('btn-close-tp').addEventListener('click', () => {
    els.titlePageModal.classList.remove('open');
  });
  document.getElementById('btn-save-tp').addEventListener('click', saveTitlePageFromModal);

  // Re-paginate when viewport width changes (e.g. narrow screens wrapping lines)
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const focusedLine = document.activeElement?.closest?.('.script-line');
      if (focusedLine && els.scriptBlocks.contains(focusedLine)) {
        const idx = Number(focusedLine.dataset.index);
        const caret = getCaretOffset(focusedLine);
        renderBlocks({ focusIndex: idx, caretPos: caret });
      } else {
        renderBlocks();
      }
    }, 150);
  });
}

/* ============================================================================
 * Initialize
 * ========================================================================== */
wireUI();
renderRibbon();
renderBlocks({ focusIndex: 0, caretPos: 0 });
setDirty(false);
