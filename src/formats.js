import {
  createBlock,
  createDefaultTitlePage,
  createEmptyDocument,
  computeRenderGroups,
  isDialogueTurnType,
} from './model.js';
import { ELEMENT_MAP } from './elements.js';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/* ============================================================================
 * 1. Native JSON (.script.json)
 * ========================================================================== */

export function serializeScriptJson(doc, extra = {}) {
  const payload = {
    format: 'scriptsolo',
    version: 1,
    updatedAt: new Date().toISOString(),
    titlePage: { ...createDefaultTitlePage(), ...(doc.titlePage || {}) },
    blocks: (doc.blocks || []).map((b) => ({
      id: b.id,
      type: ELEMENT_MAP[b.type] ? b.type : 'action',
      text: String(b.text ?? ''),
      dual: Boolean(b.dual),
    })),
    ...extra,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseScriptJson(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed || !Array.isArray(parsed.blocks)) {
    throw new Error('Invalid .script.json file: missing blocks array.');
  }
  const blocks = parsed.blocks.map((b) =>
    createBlock(b.type || 'action', b.text || '', {
      id: b.id,
      dual: Boolean(b.dual),
    })
  );
  return {
    version: parsed.version || 1,
    titlePage: { ...createDefaultTitlePage(), ...(parsed.titlePage || {}) },
    blocks: blocks.length ? blocks : [createBlock('action', '')],
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    shortcuts: parsed.shortcuts || null,
  };
}

/* ============================================================================
 * 2. Fountain (.fountain)
 * ========================================================================== */

const SCENE_HEADING_RE = /^(INT\.|EXT\.|INT\.\/EXT\.|EXT\.\/INT\.|I\/E\.?|EST\.?)\s+/i;
const TRANSITION_RE = /^[A-Z0-9\s\-'"]+TO:$/;
const ACT_NEW_RE = /^(ACT\s+[A-Z0-9]+|COLD OPEN|TEASER|TAG|PROLOGUE|EPILOGUE)$/i;
const ACT_END_RE = /^END OF\s+(ACT\s+[A-Z0-9]+|COLD OPEN|TEASER|TAG|SHOW)$/i;

export function serializeFountain(doc) {
  const lines = [];
  const tp = doc.titlePage || {};

  const titleKeys = [
    ['Title', tp.title],
    ['Credit', tp.credit],
    ['Author', tp.author],
    ['Source', tp.source],
    ['Draft date', tp.draftDate],
    ['Contact', tp.contact],
    ['Copyright', tp.copyright],
  ].filter(([, v]) => v && String(v).trim() !== '');

  if (titleKeys.length > 0) {
    for (const [k, v] of titleKeys) {
      lines.push(`${k}: ${v}`);
    }
    lines.push('');
  }

  const blocks = doc.blocks || [];
  let inDialogueGroup = false;

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const txt = String(b.text ?? '').trim();

    if (!txt && b.type !== 'action') {
      continue;
    }

    switch (b.type) {
      case 'sequence':
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`# ${txt}`);
        lines.push('');
        inDialogueGroup = false;
        break;

      case 'new_act':
      case 'end_act':
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`> ${txt.toUpperCase()} <`);
        lines.push('');
        inDialogueGroup = false;
        break;

      case 'outline':
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`= ${txt}`);
        lines.push('');
        inDialogueGroup = false;
        break;

      case 'note':
        lines.push(`[[${txt}]]`);
        lines.push('');
        inDialogueGroup = false;
        break;

      case 'scene': {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        const upper = txt.toUpperCase();
        lines.push(SCENE_HEADING_RE.test(upper) ? upper : `.${upper}`);
        lines.push('');
        inDialogueGroup = false;
        break;
      }

      case 'shot': {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`.${txt.toUpperCase()}`);
        lines.push('');
        inDialogueGroup = false;
        break;
      }

      case 'transition': {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        const upper = txt.toUpperCase();
        lines.push(upper.endsWith('TO:') ? upper : `> ${upper}`);
        lines.push('');
        inDialogueGroup = false;
        break;
      }

      case 'character': {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        const upper = txt.toUpperCase();
        const needsForce = upper !== upper.toUpperCase() || SCENE_HEADING_RE.test(upper);
        const base = needsForce ? `@${upper}` : upper;
        lines.push(b.dual ? `${base} ^` : base);
        inDialogueGroup = true;
        break;
      }

      case 'parenthetical': {
        if (!inDialogueGroup) {
          lines.push('');
        }
        const wrapped =
          txt.startsWith('(') && txt.endsWith(')') ? txt : `(${txt})`;
        lines.push(wrapped);
        inDialogueGroup = true;
        break;
      }

      case 'dialogue': {
        lines.push(txt || ' ');
        const next = blocks[i + 1];
        if (!next || (next.type !== 'parenthetical' && next.type !== 'dialogue')) {
          lines.push('');
          inDialogueGroup = false;
        }
        break;
      }

      case 'text': {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`~${txt}`);
        lines.push('');
        inDialogueGroup = false;
        break;
      }

      case 'action':
      default:
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(txt);
        lines.push('');
        inDialogueGroup = false;
        break;
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function parseFountain(raw) {
  const normalized = String(raw ?? '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const titlePage = createDefaultTitlePage();
  const blocks = [];

  let idx = 0;

  // Parse optional Fountain title page at the top of the file
  const titleKeyMap = {
    title: 'title',
    credit: 'credit',
    author: 'author',
    authors: 'author',
    source: 'source',
    'draft date': 'draftDate',
    contact: 'contact',
    copyright: 'copyright',
  };

  let scanningHeader = true;
  let lastHeaderKey = null;
  while (idx < rawLines.length && scanningHeader) {
    const line = rawLines[idx];
    if (line.trim() === '') {
      if (lastHeaderKey) {
        idx += 1;
      }
      break;
    }
    const kv = line.match(/^([A-Za-z ]+):\s*(.*)$/);
    if (kv) {
      const k = kv[1].trim().toLowerCase();
      if (k in titleKeyMap) {
        titlePage[titleKeyMap[k]] = kv[2].trim();
        lastHeaderKey = titleKeyMap[k];
        idx += 1;
        continue;
      }
    }
    if (lastHeaderKey && /^\s{2,}/.test(line)) {
      titlePage[lastHeaderKey] =
        (titlePage[lastHeaderKey] ? titlePage[lastHeaderKey] + ' ' : '') +
        line.trim();
      idx += 1;
      continue;
    }
    scanningHeader = false;
  }

  let inDialogue = false;
  let currentTurnDual = false;

  for (; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx];
    const trimmed = line.trim();

    if (trimmed === '') {
      inDialogue = false;
      currentTurnDual = false;
      continue;
    }

    // Inline note [[...]]
    if (trimmed.startsWith('[[') && trimmed.endsWith(']]')) {
      blocks.push(createBlock('note', trimmed.slice(2, -2).trim()));
      inDialogue = false;
      continue;
    }

    // Section / Sequence (# ...)
    if (/^#+\s*/.test(trimmed)) {
      blocks.push(createBlock('sequence', trimmed.replace(/^#+\s*/, '').toUpperCase()));
      inDialogue = false;
      continue;
    }

    // Synopsis / Outline (= ...)
    if (/^=\s*/.test(trimmed) && !/^={3,}$/.test(trimmed)) {
      blocks.push(createBlock('outline', trimmed.replace(/^=\s*/, '')));
      inDialogue = false;
      continue;
    }

    // Centered (> ... <) -> New Act / End Act / Text
    if (trimmed.startsWith('>') && trimmed.endsWith('<') && trimmed.length > 2) {
      const inner = trimmed.slice(1, -1).trim();
      if (ACT_END_RE.test(inner)) {
        blocks.push(createBlock('end_act', inner.toUpperCase()));
      } else if (ACT_NEW_RE.test(inner)) {
        blocks.push(createBlock('new_act', inner.toUpperCase()));
      } else {
        blocks.push(createBlock('text', inner));
      }
      inDialogue = false;
      continue;
    }

    // Forced Transition (> ...)
    if (trimmed.startsWith('>') && !trimmed.endsWith('<')) {
      blocks.push(createBlock('transition', trimmed.slice(1).trim().toUpperCase()));
      inDialogue = false;
      continue;
    }

    // Text / Lyric (~ ...)
    if (trimmed.startsWith('~')) {
      blocks.push(createBlock('text', trimmed.slice(1).trim()));
      inDialogue = false;
      continue;
    }

    // Forced Scene Heading or Shot (.something)
    if (trimmed.startsWith('.') && !trimmed.startsWith('..')) {
      const inner = trimmed.slice(1).trim().toUpperCase();
      if (SCENE_HEADING_RE.test(inner)) {
        blocks.push(createBlock('scene', inner));
      } else if (/^(CLOSE ON|ANGLE ON|POV|INSERT|WIDE|TIGHT|SHOT|PAN|TRACK)/i.test(inner)) {
        blocks.push(createBlock('shot', inner));
      } else {
        blocks.push(createBlock('scene', inner));
      }
      inDialogue = false;
      continue;
    }

    // Standard Scene Heading
    if (SCENE_HEADING_RE.test(trimmed)) {
      blocks.push(createBlock('scene', trimmed.toUpperCase()));
      inDialogue = false;
      continue;
    }

    // Dialogue / Parenthetical inside a speaking turn
    if (inDialogue) {
      if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
        blocks.push(createBlock('parenthetical', trimmed, { dual: currentTurnDual }));
      } else {
        blocks.push(createBlock('dialogue', trimmed, { dual: currentTurnDual }));
      }
      continue;
    }

    // Transition (ALL CAPS ending in TO:)
    if (TRANSITION_RE.test(trimmed)) {
      blocks.push(createBlock('transition', trimmed.toUpperCase()));
      continue;
    }

    // Character cue: preceded by blank line (or start), followed by non-blank line
    const prevLineBlank = idx === 0 || rawLines[idx - 1].trim() === '';
    const nextLine = idx + 1 < rawLines.length ? rawLines[idx + 1].trim() : '';
    const isForcedChar = trimmed.startsWith('@');
    const isUpperCue =
      trimmed === trimmed.toUpperCase() &&
      /[A-Z]/.test(trimmed) &&
      !SCENE_HEADING_RE.test(trimmed);

    if (prevLineBlank && nextLine !== '' && (isForcedChar || isUpperCue)) {
      let charText = isForcedChar ? trimmed.slice(1).trim() : trimmed;
      let isDual = false;
      if (charText.endsWith('^')) {
        isDual = true;
        charText = charText.slice(0, -1).trim();
      }
      blocks.push(
        createBlock('character', charText.toUpperCase(), { dual: isDual })
      );
      inDialogue = true;
      currentTurnDual = isDual;
      continue;
    }

    // Fallback Action
    blocks.push(createBlock('action', trimmed));
  }

  if (blocks.length === 0) {
    return createEmptyDocument();
  }

  return {
    version: 1,
    titlePage,
    blocks,
    updatedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * 3. Final Draft (.fdx) XML
 * ========================================================================== */

const TYPE_TO_FDX = {
  scene: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  parenthetical: 'Parenthetical',
  dialogue: 'Dialogue',
  transition: 'Transition',
  shot: 'Shot',
  text: 'General',
  note: 'ScriptNote',
  outline: 'Outline',
  new_act: 'New Act',
  end_act: 'End Act',
  sequence: 'Sequence',
};

const FDX_TO_TYPE = {
  'scene heading': 'scene',
  scene: 'scene',
  action: 'action',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  transition: 'transition',
  shot: 'shot',
  general: 'text',
  text: 'text',
  scriptnote: 'note',
  'script note': 'note',
  note: 'note',
  outline: 'outline',
  synopsis: 'outline',
  'new act': 'new_act',
  'end act': 'end_act',
  sequence: 'sequence',
};

function renderFdxParagraph(block, indent = '    ') {
  const fdxType = TYPE_TO_FDX[block.type] || 'Action';
  return `${indent}<Paragraph Type="${escapeXml(fdxType)}">\n${indent}  <Text>${escapeXml(
    block.text
  )}</Text>\n${indent}</Paragraph>`;
}

export function serializeFdx(doc) {
  const tp = doc.titlePage || {};
  const groups = computeRenderGroups(doc.blocks || []);
  const contentLines = [];

  for (const g of groups) {
    if (g.kind === 'single') {
      contentLines.push(renderFdxParagraph(g.block));
    } else if (g.kind === 'turn') {
      for (const b of g.blocks) {
        contentLines.push(renderFdxParagraph(b));
      }
    } else if (g.kind === 'dual_pair') {
      contentLines.push('    <Paragraph>');
      contentLines.push('      <DualDialogue>');
      for (const b of g.left) {
        contentLines.push(renderFdxParagraph(b, '        '));
      }
      for (const b of g.right) {
        contentLines.push(renderFdxParagraph(b, '        '));
      }
      contentLines.push('      </DualDialogue>');
      contentLines.push('    </Paragraph>');
    }
  }

  const titleLines = [
    tp.title || 'UNTITLED SCRIPT',
    tp.credit || '',
    tp.author || '',
    tp.source || '',
    tp.draftDate || '',
    tp.contact || '',
    tp.copyright || '',
  ]
    .filter((v) => String(v).trim() !== '')
    .map(
      (line) =>
        `        <Paragraph Alignment="Center"><Text>${escapeXml(line)}</Text></Paragraph>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <Content>
${contentLines.join('\n')}
  </Content>
  <TitlePage>
    <Content>
${titleLines}
    </Content>
  </TitlePage>
</FinalDraft>
`;
}

/**
 * Pure-JS FDX XML parser (works identically in Browser and JavaScriptCore CLI).
 */
export function parseFdx(rawXml) {
  const xml = String(rawXml ?? '');
  if (!xml.includes('<FinalDraft') && !xml.includes('<Paragraph')) {
    throw new Error('Invalid .fdx file: missing FinalDraft XML structure.');
  }

  const titlePage = createDefaultTitlePage();

  // Extract TitlePage text lines if present
  const titlePageMatch = xml.match(/<TitlePage>([\s\S]*?)<\/TitlePage>/i);
  if (titlePageMatch) {
    const tpParagraphs = [];
    const tpRe = /<Paragraph[^>]*>([\s\S]*?)<\/Paragraph>/gi;
    let m;
    while ((m = tpRe.exec(titlePageMatch[1])) !== null) {
      const txt = extractTextElements(m[1]).trim();
      if (txt) tpParagraphs.push(txt);
    }
    if (tpParagraphs[0]) titlePage.title = tpParagraphs[0];
    if (tpParagraphs[1]) titlePage.credit = tpParagraphs[1];
    if (tpParagraphs[2]) titlePage.author = tpParagraphs[2];
  }

  // Extract main <Content> (outside TitlePage)
  const withoutTitlePage = xml.replace(/<TitlePage>[\s\S]*?<\/TitlePage>/gi, '');
  const contentMatch = withoutTitlePage.match(/<Content[^>]*>([\s\S]*?)<\/Content>/i);
  const body = contentMatch ? contentMatch[1] : withoutTitlePage;

  const blocks = [];
  let cursor = 0;

  while (cursor < body.length) {
    const nextPara = body.indexOf('<Paragraph', cursor);
    const nextDual = body.indexOf('<DualDialogue', cursor);

    if (nextPara === -1 && nextDual === -1) break;

    if (nextDual !== -1 && (nextPara === -1 || nextDual < nextPara)) {
      const dualClose = body.indexOf('</DualDialogue>', nextDual);
      if (dualClose === -1) break;
      const dualInner = body.slice(nextDual, dualClose);
      parseDualDialogueInner(dualInner, blocks);
      cursor = dualClose + '</DualDialogue>'.length;
    } else {
      const tagEnd = body.indexOf('>', nextPara);
      if (tagEnd === -1) break;
      const openTag = body.slice(nextPara, tagEnd + 1);

      // Check if this outer <Paragraph> wraps a <DualDialogue>
      const paraClose = findMatchingParagraphClose(body, tagEnd + 1);
      if (paraClose === -1) break;
      const inner = body.slice(tagEnd + 1, paraClose);

      if (inner.includes('<DualDialogue')) {
        const dualStart = inner.indexOf('<DualDialogue');
        const dualEnd = inner.indexOf('</DualDialogue>', dualStart);
        const dualInner = dualEnd !== -1 ? inner.slice(dualStart, dualEnd) : inner;
        parseDualDialogueInner(dualInner, blocks);
      } else {
        const paraTypeMatch = openTag.match(/\bType\s*=\s*"([^"]*)"/i);
        const fdxType = paraTypeMatch ? paraTypeMatch[1].toLowerCase() : 'action';
        const mappedType = FDX_TO_TYPE[fdxType] || 'action';
        const text = extractTextElements(inner);
        blocks.push(createBlock(mappedType, text));
      }
      cursor = paraClose + '</Paragraph>'.length;
    }
  }

  return {
    version: 1,
    titlePage,
    blocks: blocks.length ? blocks : [createBlock('action', '')],
    updatedAt: new Date().toISOString(),
  };
}

function findMatchingParagraphClose(str, fromIndex) {
  let depth = 1;
  let pos = fromIndex;
  while (pos < str.length) {
    const openIdx = str.indexOf('<Paragraph', pos);
    const closeIdx = str.indexOf('</Paragraph>', pos);
    if (closeIdx === -1) return -1;
    if (openIdx !== -1 && openIdx < closeIdx) {
      depth += 1;
      pos = openIdx + '<Paragraph'.length;
    } else {
      depth -= 1;
      if (depth === 0) return closeIdx;
      pos = closeIdx + '</Paragraph>'.length;
    }
  }
  return -1;
}

function parseDualDialogueInner(dualInner, outBlocks) {
  const paraRe = /<Paragraph([^>]*)>([\s\S]*?)<\/Paragraph>/gi;
  let turnCount = 0;
  let m;
  while ((m = paraRe.exec(dualInner)) !== null) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const typeMatch = attrs.match(/\bType\s*=\s*"([^"]*)"/i);
    const fdxType = typeMatch ? typeMatch[1].toLowerCase() : 'action';
    const mappedType = FDX_TO_TYPE[fdxType] || 'action';
    if (mappedType === 'character') turnCount += 1;
    const isDualRight = turnCount >= 2 && isDialogueTurnType(mappedType);
    outBlocks.push(
      createBlock(mappedType, extractTextElements(inner), { dual: isDualRight })
    );
  }
}

function extractTextElements(fragment) {
  const parts = [];
  const textRe = /<Text[^>]*>([\s\S]*?)<\/Text>/gi;
  let m;
  while ((m = textRe.exec(fragment)) !== null) {
    parts.push(unescapeXml(m[1]));
  }
  return parts.join('');
}

/* ============================================================================
 * 4. Plain Text (.txt)
 * ========================================================================== */

export function serializePlainText(doc) {
  const lines = [];
  const tp = doc.titlePage || {};
  if (tp.title) {
    lines.push(tp.title.toUpperCase());
    if (tp.credit || tp.author) {
      lines.push(`${tp.credit || 'Written by'} ${tp.author || ''}`.trim());
    }
    lines.push('');
    lines.push('='.repeat(60));
    lines.push('');
  }

  for (const b of doc.blocks || []) {
    const txt = String(b.text ?? '');
    switch (b.type) {
      case 'scene':
      case 'shot':
        lines.push('');
        lines.push(txt.toUpperCase());
        lines.push('');
        break;
      case 'character':
        lines.push('');
        lines.push(' '.repeat(22) + txt.toUpperCase() + (b.dual ? ' [DUAL]' : ''));
        break;
      case 'parenthetical':
        lines.push(' '.repeat(16) + txt);
        break;
      case 'dialogue':
        lines.push(' '.repeat(10) + txt);
        break;
      case 'transition':
        lines.push('');
        lines.push(' '.repeat(42) + txt.toUpperCase());
        lines.push('');
        break;
      case 'new_act':
      case 'end_act':
      case 'sequence':
        lines.push('');
        lines.push(' '.repeat(20) + txt.toUpperCase());
        lines.push('');
        break;
      case 'note':
        lines.push(`[NOTE: ${txt}]`);
        break;
      case 'outline':
        lines.push(`[OUTLINE: ${txt}]`);
        break;
      default:
        lines.push(txt);
        lines.push('');
        break;
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function parsePlainText(raw) {
  // Reuse Fountain's smart structural heuristics for plain text scripts,
  // plus handle [NOTE: ...] and [OUTLINE: ...] tags
  const normalized = String(raw ?? '').replace(/\r\n?/g, '\n');
  const preprocessed = normalized
    .split('\n')
    .map((line) => {
      const noteM = line.match(/^\s*\[NOTE:\s*(.*)\]\s*$/i);
      if (noteM) return `[[${noteM[1]}]]`;
      const outM = line.match(/^\s*\[OUTLINE:\s*(.*)\]\s*$/i);
      if (outM) return `= ${outM[1]}`;
      return line;
    })
    .join('\n');
  return parseFountain(preprocessed);
}

/* ============================================================================
 * Unified Importer
 * ========================================================================== */

export function importDocumentByFilename(filename, content) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.script.json')) {
    return parseScriptJson(content);
  }
  if (lower.endsWith('.fdx')) {
    return parseFdx(content);
  }
  if (lower.endsWith('.fountain') || lower.endsWith('.spmd')) {
    return parseFountain(content);
  }
  return parsePlainText(content);
}
