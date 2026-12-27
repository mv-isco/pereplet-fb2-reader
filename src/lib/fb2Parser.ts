import JSZip from 'jszip';
import {
  BookBlock,
  EpigraphData,
  FootnoteItem,
  InlineNode,
  ParsedFb2Book,
  PoemStanza,
  TableCellData,
  TocItem,
} from '../types/book';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: '&#160;',
  ndash: '&#8211;',
  mdash: '&#8212;',
  laquo: '&#171;',
  raquo: '&#187;',
  hellip: '&#8230;',
  copy: '&#169;',
  reg: '&#174;',
  trade: '&#8482;',
  ldquo: '&#8220;',
  rdquo: '&#8221;',
  lsquo: '&#8216;',
  rsquo: '&#8217;',
  bdquo: '&#8222;',
  sect: '&#167;',
  No: '&#8470;',
  numero: '&#8470;',
};

export function normalizeEncodingLabel(rawEncoding: string): string {
  const cleaned = rawEncoding.trim().toLowerCase();
  if (
    cleaned === 'windows-1251' ||
    cleaned === 'cp1251' ||
    cleaned === 'win-1251' ||
    cleaned === 'cp-1251' ||
    cleaned === 'windows1251'
  ) {
    return 'windows-1251';
  }
  if (cleaned === 'koi8-r' || cleaned === 'koi8' || cleaned === 'koi8r') {
    return 'koi8-r';
  }
  if (cleaned === 'koi8-u' || cleaned === 'koi8u') {
    return 'koi8-u';
  }
  if (cleaned === 'ibm866' || cleaned === 'cp866' || cleaned === '866') {
    return 'ibm866';
  }
  if (cleaned === 'iso-8859-5') {
    return 'iso-8859-5';
  }
  if (cleaned === 'utf-16le' || cleaned === 'utf-16') {
    return 'utf-16le';
  }
  if (cleaned === 'utf-16be') {
    return 'utf-16be';
  }
  if (cleaned === 'utf-8' || cleaned === 'utf8') {
    return 'utf-8';
  }
  return cleaned || 'utf-8';
}

export function sanitizeFb2Xml(xml: string): string {
  let cleaned = xml.replace(/^\uFEFF/, '').trimStart();

  // Обновляем encoding в XML-заголовке на utf-8 после декодирования
  cleaned = cleaned.replace(
    /(<\?xml[^>]*?\bencoding\s*=\s*["'])([^"']+)(["'][^>]*?\?>)/i,
    '$1utf-8$3'
  );

  // Удаляем недопустимые управляющие символы XML 1.0 (кроме \t, \n, \r)
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

  // Заменяем частые именованные HTML-сущности, встречающиеся в старых FB2
  cleaned = cleaned.replace(/&([a-zA-Z]+);/g, (full, name: string) => {
    if (name === 'amp' || name === 'lt' || name === 'gt' || name === 'quot' || name === 'apos') {
      return full;
    }
    return NAMED_HTML_ENTITIES[name] ?? `&amp;${name};`;
  });

  // Экранируем «висячие» амперсанды
  cleaned = cleaned.replace(
    /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
    '&amp;'
  );

  return cleaned;
}

export function decodeFb2Buffer(input: ArrayBuffer | Uint8Array): {
  xmlText: string;
  detectedEncoding: string;
} {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  // 1. Проверка BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { xmlText: sanitizeFb2Xml(text), detectedEncoding: 'utf-8' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
    return { xmlText: sanitizeFb2Xml(text), detectedEncoding: 'utf-16le' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
    return { xmlText: sanitizeFb2Xml(text), detectedEncoding: 'utf-16be' };
  }

  // 2. Читаем первые 512 байт как ASCII для поиска encoding="..." в XML-прологе
  const headerSlice = bytes.subarray(0, Math.min(512, bytes.length));
  let asciiHeader = '';
  for (let i = 0; i < headerSlice.length; i++) {
    asciiHeader += String.fromCharCode(headerSlice[i]);
  }

  const match = asciiHeader.match(/<\?xml[^>]*?\bencoding\s*=\s*["']([^"']+)["'][^>]*?\?>/i);
  const declared = match ? normalizeEncodingLabel(match[1]) : null;

  if (declared && declared !== 'utf-8') {
    try {
      const decoded = new TextDecoder(declared).decode(bytes);
      return { xmlText: sanitizeFb2Xml(decoded), detectedEncoding: declared };
    } catch {
      // Если браузер не знает редкую метку, переходим к автоопределению ниже
    }
  }

  // 3. Строгая проверка UTF-8; при ошибке декодируем как windows-1251
  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { xmlText: sanitizeFb2Xml(utf8Text), detectedEncoding: 'utf-8' };
  } catch {
    const win1251Text = new TextDecoder('windows-1251').decode(bytes);
    return { xmlText: sanitizeFb2Xml(win1251Text), detectedEncoding: 'windows-1251' };
  }
}

function isZipBuffer(bytes: Uint8Array, fileName?: string): boolean {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  ) {
    return true;
  }
  return Boolean(fileName && fileName.toLowerCase().endsWith('.zip'));
}

export async function extractFb2FromBuffer(
  input: ArrayBuffer | Uint8Array,
  fileName?: string
): Promise<ArrayBuffer> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZipBuffer(bytes, fileName)) {
    if (input instanceof Uint8Array) {
      return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
    }
    return input;
  }

  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);

  const fb2Entry =
    entries.find((e) => e.name.toLowerCase().endsWith('.fb2')) ??
    entries.find((e) => e.name.toLowerCase().endsWith('.xml')) ??
    entries[0];

  if (!fb2Entry) {
    throw new Error('В архиве не найден файл книги .fb2');
  }

  return fb2Entry.async('arraybuffer');
}

function localTag(node: Element): string {
  return (node.localName || node.tagName.split(':').pop() || '').toLowerCase();
}

function childElements(parent: Element, tagName?: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const el = parent.children[i];
    if (!tagName || localTag(el) === tagName) {
      result.push(el);
    }
  }
  return result;
}

function firstChildElement(parent: Element | null | undefined, tagName: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    const el = parent.children[i];
    if (localTag(el) === tagName) {
      return el;
    }
  }
  return null;
}

function getHrefAttr(el: Element): string {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (local === 'href') {
      return attr.value.trim();
    }
  }
  return '';
}

function inferImageMime(base64: string, declaredType?: string | null): string {
  if (declaredType && declaredType.startsWith('image/')) {
    return declaredType;
  }
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

function inlineToPlainText(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
        case 'code':
          return n.text;
        case 'note-ref':
          return n.label;
        case 'image':
          return n.alt ?? '';
        default:
          return inlineToPlainText(n.children);
      }
    })
    .join('');
}

function parseInlineNodes(
  element: Element,
  notesSet: Set<string>
): InlineNode[] {
  const result: InlineNode[] = [];

  for (let i = 0; i < element.childNodes.length; i++) {
    const child = element.childNodes[i];
    if (child.nodeType === 3) {
      // Text node
      const raw = child.nodeValue ?? '';
      const normalized = raw.replace(/\s+/g, ' ');
      if (normalized) {
        result.push({ type: 'text', text: normalized });
      }
      continue;
    }
    if (child.nodeType !== 1) continue;

    const el = child as Element;
    const tag = localTag(el);

    if (tag === 'emphasis' || tag === 'i' || tag === 'em') {
      result.push({ type: 'emphasis', children: parseInlineNodes(el, notesSet) });
    } else if (tag === 'strong' || tag === 'b') {
      result.push({ type: 'strong', children: parseInlineNodes(el, notesSet) });
    } else if (tag === 'strikethrough' || tag === 's' || tag === 'del') {
      result.push({ type: 'strikethrough', children: parseInlineNodes(el, notesSet) });
    } else if (tag === 'sub') {
      result.push({ type: 'sub', children: parseInlineNodes(el, notesSet) });
    } else if (tag === 'sup') {
      result.push({ type: 'sup', children: parseInlineNodes(el, notesSet) });
    } else if (tag === 'code') {
      result.push({ type: 'code', text: el.textContent ?? '' });
    } else if (tag === 'image') {
      const href = getHrefAttr(el);
      const imageId = href.startsWith('#') ? href.slice(1) : href;
      if (imageId) {
        result.push({
          type: 'image',
          imageId,
          alt: el.getAttribute('alt') ?? undefined,
        });
      }
    } else if (tag === 'a') {
      const href = getHrefAttr(el);
      const linkType = (el.getAttribute('type') || '').toLowerCase();
      const targetId = href.startsWith('#') ? href.slice(1) : '';
      const label = (el.textContent || '').trim() || '[*]';

      if (targetId && (linkType === 'note' || linkType === 'comment' || notesSet.has(targetId))) {
        result.push({
          type: 'note-ref',
          noteId: targetId,
          label,
        });
      } else {
        result.push({
          type: 'link',
          href: href || '#',
          children: parseInlineNodes(el, notesSet),
        });
      }
    } else {
      // Нестандартный инлайн-тег (например <style>) — сохраняем содержимое
      result.push(...parseInlineNodes(el, notesSet));
    }
  }

  return result;
}

function parseTitleLines(titleEl: Element, notesSet: Set<string>): InlineNode[][] {
  const lines: InlineNode[][] = [];
  const children = childElements(titleEl);
  if (children.length === 0) {
    const inline = parseInlineNodes(titleEl, notesSet);
    if (inline.length > 0) lines.push(inline);
    return lines;
  }

  for (const child of children) {
    const tag = localTag(child);
    if (tag === 'p' || tag === 'subtitle') {
      const inline = parseInlineNodes(child, notesSet);
      if (inline.length > 0) {
        lines.push(inline);
      }
    }
  }
  return lines;
}

function parseEpigraphLike(
  container: Element,
  notesSet: Set<string>
): EpigraphData {
  const paragraphs: InlineNode[][] = [];
  const authors: InlineNode[][] = [];

  for (const child of childElements(container)) {
    const tag = localTag(child);
    if (tag === 'text-author') {
      const inline = parseInlineNodes(child, notesSet);
      if (inline.length > 0) authors.push(inline);
    } else if (tag === 'p' || tag === 'subtitle' || tag === 'v') {
      const inline = parseInlineNodes(child, notesSet);
      if (inline.length > 0) paragraphs.push(inline);
    } else if (tag === 'poem') {
      for (const stanza of childElements(child, 'stanza')) {
        for (const v of childElements(stanza, 'v')) {
          const inline = parseInlineNodes(v, notesSet);
          if (inline.length > 0) paragraphs.push(inline);
        }
      }
      for (const author of childElements(child, 'text-author')) {
        const inline = parseInlineNodes(author, notesSet);
        if (inline.length > 0) authors.push(inline);
      }
    }
  }

  return { paragraphs, authors };
}

function parseXmlDocument(xmlText: string): Document {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
  const parserError = xmlDoc.getElementsByTagName('parsererror');
  if (parserError.length === 0) {
    return xmlDoc;
  }
  // Fallback на text/html для книг с нарушенной XML-структурой
  return parser.parseFromString(xmlText, 'text/html');
}

function parseNotesBodies(
  noteBodies: Element[]
): Record<string, FootnoteItem> {
  const notes: Record<string, FootnoteItem> = {};
  const emptySet = new Set<string>();

  const collectSections = (parent: Element) => {
    for (const child of childElements(parent)) {
      const tag = localTag(child);
      if (tag === 'section') {
        const id = child.getAttribute('id')?.trim();
        if (id) {
          const titleEl = firstChildElement(child, 'title');
          const titleText = titleEl ? (titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
          const paragraphs: InlineNode[][] = [];

          for (const secChild of childElements(child)) {
            const secTag = localTag(secChild);
            if (secTag === 'title') continue;
            if (secTag === 'p' || secTag === 'subtitle' || secTag === 'v') {
              const inline = parseInlineNodes(secChild, emptySet);
              if (inline.length > 0) paragraphs.push(inline);
            } else if (secTag === 'poem' || secTag === 'cite' || secTag === 'epigraph') {
              const text = (secChild.textContent || '').replace(/\s+/g, ' ').trim();
              if (text) paragraphs.push([{ type: 'text', text }]);
            }
          }

          if (paragraphs.length === 0) {
            const fallback = (child.textContent || '').replace(/\s+/g, ' ').trim();
            if (fallback) {
              paragraphs.push([{ type: 'text', text: fallback }]);
            }
          }

          const plainText = paragraphs.map(inlineToPlainText).join(' ').trim();
          notes[id] = {
            id,
            title: titleText || id,
            paragraphs,
            plainText,
          };
        }
        collectSections(child);
      } else if (child.getAttribute('id')) {
        const id = child.getAttribute('id')!.trim();
        const inline = parseInlineNodes(child, emptySet);
        if (id && inline.length > 0 && !notes[id]) {
          notes[id] = {
            id,
            title: 'Примечание',
            paragraphs: [inline],
            plainText: inlineToPlainText(inline).trim(),
          };
        }
      }
    }
  };

  for (const body of noteBodies) {
    collectSections(body);
  }

  return notes;
}

export function parseFb2Xml(xmlText: string, detectedEncoding = 'utf-8'): ParsedFb2Book {
  const doc = parseXmlDocument(xmlText);
  const root =
    doc.documentElement && localTag(doc.documentElement) === 'fictionbook'
      ? doc.documentElement
      : (Array.from(doc.getElementsByTagName('*')).find(
          (el) => localTag(el) === 'fictionbook'
        ) ?? doc.documentElement);

  if (!root) {
    throw new Error('Не удалось распознать структуру файла FB2');
  }

  // 1. Бинарные ресурсы (<binary>)
  const binaries: Record<string, string> = {};
  const allElements = root.getElementsByTagName('*');
  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i];
    if (localTag(el) === 'binary') {
      const id = el.getAttribute('id')?.trim();
      const rawBase64 = (el.textContent || '').replace(/\s+/g, '');
      if (id && rawBase64) {
        const mime = inferImageMime(rawBase64, el.getAttribute('content-type'));
        binaries[id] = `data:${mime};base64,${rawBase64}`;
      }
    }
  }

  // 2. Метаданные (<description><title-info>)
  const description = firstChildElement(root, 'description');
  const titleInfo = firstChildElement(description, 'title-info');

  const bookTitle =
    firstChildElement(titleInfo, 'book-title')?.textContent?.replace(/\s+/g, ' ').trim() ||
    'Без названия';

  const authorEls = titleInfo ? childElements(titleInfo, 'author') : [];
  const authorsList = authorEls
    .map((authorEl) => {
      const first = firstChildElement(authorEl, 'first-name')?.textContent?.trim() || '';
      const middle = firstChildElement(authorEl, 'middle-name')?.textContent?.trim() || '';
      const last = firstChildElement(authorEl, 'last-name')?.textContent?.trim() || '';
      const nick = firstChildElement(authorEl, 'nickname')?.textContent?.trim() || '';
      const full = [first, middle, last].filter(Boolean).join(' ').trim();
      return full || nick;
    })
    .filter(Boolean);

  const author = authorsList.length > 0 ? authorsList.join(', ') : 'Неизвестный автор';

  const sequenceEl = firstChildElement(titleInfo, 'sequence');
  const sequenceName = sequenceEl?.getAttribute('name')?.trim() || undefined;
  const sequenceNumber = sequenceEl?.getAttribute('number')?.trim() || undefined;

  const lang =
    firstChildElement(titleInfo, 'lang')?.textContent?.trim().toLowerCase() || 'ru';
  const year = firstChildElement(titleInfo, 'date')?.textContent?.trim() || undefined;

  const annotationEl = firstChildElement(titleInfo, 'annotation');
  const annotation = annotationEl
    ? childElements(annotationEl)
        .map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n\n')
    : undefined;

  // Обложка
  let coverDataUrl: string | undefined;
  const coverpageEl = firstChildElement(titleInfo, 'coverpage');
  const coverImageEl = firstChildElement(coverpageEl, 'image');
  if (coverImageEl) {
    const href = getHrefAttr(coverImageEl);
    const coverId = href.startsWith('#') ? href.slice(1) : href;
    if (coverId && binaries[coverId]) {
      coverDataUrl = binaries[coverId];
    }
  }
  if (!coverDataUrl) {
    const fallbackCoverKey = Object.keys(binaries).find((k) =>
      k.toLowerCase().includes('cover')
    );
    if (fallbackCoverKey) {
      coverDataUrl = binaries[fallbackCoverKey];
    }
  }

  // 3. Разделение основного текста и сносок (<body name="notes">)
  const bodies = childElements(root, 'body');
  const noteBodies: Element[] = [];
  const mainBodies: Element[] = [];

  for (const body of bodies) {
    const bodyName = (body.getAttribute('name') || '').trim().toLowerCase();
    if (bodyName === 'notes' || bodyName === 'comments' || bodyName === 'footnotes') {
      noteBodies.push(body);
    } else {
      mainBodies.push(body);
    }
  }

  if (mainBodies.length === 0 && bodies.length > 0) {
    mainBodies.push(bodies[0]);
  }

  const notes = parseNotesBodies(noteBodies);
  const notesSet = new Set(Object.keys(notes));

  // 4. Построение блоков книги и дерева оглавления
  const blocks: BookBlock[] = [];
  const toc: TocItem[] = [];
  let sectionCounter = 0;

  const pushBlock = (
    block:
      | Omit<Extract<BookBlock, { type: 'title' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'subtitle' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'paragraph' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'epigraph' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'poem' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'cite' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'empty-line' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'image' }>, 'index'>
      | Omit<Extract<BookBlock, { type: 'table' }>, 'index'>
  ): number => {
    const index = blocks.length;
    blocks.push({ ...block, index } as BookBlock);
    return index;
  };

  const processFlowElement = (
    el: Element,
    sectionId: string,
    level: number,
    state: { needFirstParagraph: boolean; allowDropCapNext: boolean }
  ) => {
    const tag = localTag(el);
    const anchorId = el.getAttribute('id')?.trim() || undefined;

    if (tag === 'title') {
      const lines = parseTitleLines(el, notesSet);
      if (lines.length > 0) {
        const plainText = lines.map(inlineToPlainText).join(' — ').trim();
        pushBlock({
          type: 'title',
          sectionId,
          anchorId,
          level,
          lines,
          plainText,
        });
        state.needFirstParagraph = true;
        state.allowDropCapNext = level === 1;
      }
    } else if (tag === 'subtitle') {
      const content = parseInlineNodes(el, notesSet);
      if (content.length > 0) {
        pushBlock({
          type: 'subtitle',
          sectionId,
          anchorId,
          content,
          plainText: inlineToPlainText(content).trim(),
        });
        state.needFirstParagraph = true;
      }
    } else if (tag === 'p') {
      const content = parseInlineNodes(el, notesSet);
      const plainText = inlineToPlainText(content).trim();
      if (content.length > 0) {
        const isFirst = state.needFirstParagraph;
        const canDropCap = state.allowDropCapNext;
        pushBlock({
          type: 'paragraph',
          sectionId,
          anchorId,
          content,
          isFirstInSection: isFirst,
          allowDropCap: canDropCap,
          plainText,
        });
        if (plainText.length > 0) {
          state.needFirstParagraph = false;
          state.allowDropCapNext = false;
        }
      }
    } else if (tag === 'epigraph') {
      const ep = parseEpigraphLike(el, notesSet);
      if (ep.paragraphs.length > 0 || ep.authors.length > 0) {
        const plainText = [...ep.paragraphs, ...ep.authors].map(inlineToPlainText).join(' ').trim();
        pushBlock({
          type: 'epigraph',
          sectionId,
          anchorId,
          paragraphs: ep.paragraphs,
          authors: ep.authors,
          plainText,
        });
      }
    } else if (tag === 'cite') {
      const cite = parseEpigraphLike(el, notesSet);
      if (cite.paragraphs.length > 0 || cite.authors.length > 0) {
        const plainText = [...cite.paragraphs, ...cite.authors]
          .map(inlineToPlainText)
          .join(' ')
          .trim();
        pushBlock({
          type: 'cite',
          sectionId,
          anchorId,
          paragraphs: cite.paragraphs,
          authors: cite.authors,
          plainText,
        });
      }
    } else if (tag === 'poem') {
      const titleEl = firstChildElement(el, 'title');
      const poemTitle = titleEl ? parseTitleLines(titleEl, notesSet) : undefined;
      const epigraphs = childElements(el, 'epigraph').map((ep) => parseEpigraphLike(ep, notesSet));
      const stanzas: PoemStanza[] = [];

      for (const stanzaEl of childElements(el, 'stanza')) {
        const stTitleEl = firstChildElement(stanzaEl, 'title');
        const stTitle = stTitleEl ? parseTitleLines(stTitleEl, notesSet) : undefined;
        const verses = childElements(stanzaEl, 'v')
          .map((vEl) => parseInlineNodes(vEl, notesSet))
          .filter((v) => v.length > 0);
        if (verses.length > 0) {
          stanzas.push({ title: stTitle, verses });
        }
      }

      // Если стихи записаны сразу тегами <v> без <stanza>
      if (stanzas.length === 0) {
        const directVerses = childElements(el, 'v')
          .map((vEl) => parseInlineNodes(vEl, notesSet))
          .filter((v) => v.length > 0);
        if (directVerses.length > 0) {
          stanzas.push({ verses: directVerses });
        }
      }

      const poemAuthors = childElements(el, 'text-author')
        .map((a) => parseInlineNodes(a, notesSet))
        .filter((a) => a.length > 0);
      const poemDate = firstChildElement(el, 'date')?.textContent?.trim() || undefined;

      if (stanzas.length > 0) {
        const plainText = stanzas
          .flatMap((s) => s.verses.map(inlineToPlainText))
          .join(' / ')
          .trim();
        pushBlock({
          type: 'poem',
          sectionId,
          anchorId,
          title: poemTitle,
          epigraphs: epigraphs.length > 0 ? epigraphs : undefined,
          stanzas,
          authors: poemAuthors,
          date: poemDate,
          plainText,
        });
      }
    } else if (tag === 'empty-line') {
      pushBlock({
        type: 'empty-line',
        sectionId,
        plainText: '',
      });
      state.needFirstParagraph = true;
      state.allowDropCapNext = false;
    } else if (tag === 'image') {
      const href = getHrefAttr(el);
      const imageId = href.startsWith('#') ? href.slice(1) : href;
      if (imageId) {
        pushBlock({
          type: 'image',
          sectionId,
          anchorId,
          imageId,
          alt: el.getAttribute('alt') ?? undefined,
          title: el.getAttribute('title') ?? undefined,
          plainText: el.getAttribute('title') || el.getAttribute('alt') || '',
        });
      }
    } else if (tag === 'table') {
      const rows: { cells: TableCellData[] }[] = [];
      for (const tr of childElements(el, 'tr')) {
        const cells: TableCellData[] = [];
        for (const cellEl of childElements(tr)) {
          const cellTag = localTag(cellEl);
          if (cellTag === 'th' || cellTag === 'td') {
            cells.push({
              isHeader: cellTag === 'th',
              content: parseInlineNodes(cellEl, notesSet),
              colSpan: Number(cellEl.getAttribute('colspan')) || undefined,
              rowSpan: Number(cellEl.getAttribute('rowspan')) || undefined,
            });
          }
        }
        if (cells.length > 0) rows.push({ cells });
      }
      if (rows.length > 0) {
        const plainText = rows
          .flatMap((r) => r.cells.map((c) => inlineToPlainText(c.content)))
          .join(' ')
          .trim();
        pushBlock({
          type: 'table',
          sectionId,
          anchorId,
          rows,
          plainText,
        });
      }
    } else if (tag === 'annotation') {
      for (const child of childElements(el)) {
        processFlowElement(child, sectionId, level, state);
      }
    }
  };

  const processSection = (sectionEl: Element, level: number): TocItem | null => {
    sectionCounter += 1;
    const sectionId = sectionEl.getAttribute('id')?.trim() || `sec-${sectionCounter}`;
    const startBlockIndex = blocks.length;
    const state = { needFirstParagraph: true, allowDropCapNext: level === 1 };

    const titleEl = firstChildElement(sectionEl, 'title');
    let sectionTitle = '';
    if (titleEl) {
      const lines = parseTitleLines(titleEl, notesSet);
      sectionTitle = lines
        .map((line) => inlineToPlainText(line).trim())
        .filter(Boolean)
        .join('. ');
    }

    const childTocItems: TocItem[] = [];

    for (const child of childElements(sectionEl)) {
      const tag = localTag(child);
      if (tag === 'section') {
        const subToc = processSection(child, level + 1);
        if (subToc) {
          childTocItems.push(subToc);
        }
      } else {
        processFlowElement(child, sectionId, level, state);
      }
    }

    if (!sectionTitle && level === 1) {
      const subtitleEl = firstChildElement(sectionEl, 'subtitle');
      if (subtitleEl) {
        sectionTitle = (subtitleEl.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }

    if (sectionTitle || childTocItems.length > 0) {
      return {
        id: sectionId,
        title: sectionTitle || `Раздел ${sectionCounter}`,
        blockIndex: Math.min(startBlockIndex, Math.max(0, blocks.length - 1)),
        level,
        children: childTocItems,
      };
    }

    return null;
  };

  for (const body of mainBodies) {
    const rootState = { needFirstParagraph: true, allowDropCapNext: false };
    const rootSectionId = 'sec-intro';
    for (const child of childElements(body)) {
      const tag = localTag(child);
      if (tag === 'section') {
        const item = processSection(child, 1);
        if (item) {
          toc.push(item);
        }
      } else {
        processFlowElement(child, rootSectionId, 0, rootState);
      }
    }
  }

  return {
    meta: {
      title: bookTitle,
      author,
      sequenceName,
      sequenceNumber,
      annotation,
      lang,
      year,
      coverDataUrl,
      totalBlocks: blocks.length,
      encoding: detectedEncoding,
    },
    content: {
      toc,
      blocks,
      notes,
      binaries,
    },
  };
}

export async function parseFb2FileBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName?: string
): Promise<ParsedFb2Book> {
  const fb2Buffer = await extractFb2FromBuffer(buffer, fileName);
  const { xmlText, detectedEncoding } = decodeFb2Buffer(fb2Buffer);
  return parseFb2Xml(xmlText, detectedEncoding);
}
