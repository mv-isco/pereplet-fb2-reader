import { BookBlock, ParsedFb2Book, TocItem } from '../types/book';

const CHAPTER_HEADING_RE =
  /^(?:(?:глава|часть|раздел|книга|том|действие|акт|песнь|пролог|эпилог|предисловие|введение)(?=\s|[.:—–-]|$).*|[IVXLCDM]{1,7}\.\s+.+)$/i;

function decodePlainTextBuffer(input: ArrayBuffer | Uint8Array): {
  text: string;
  encoding: string;
} {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  }
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: utf8, encoding: 'utf-8' };
  } catch {
    const win = new TextDecoder('windows-1251').decode(bytes);
    return { text: win, encoding: 'windows-1251' };
  }
}

export function parseTxtBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'Книга.txt'
): ParsedFb2Book {
  const { text, encoding } = decodePlainTextBuffer(buffer);
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const rawTitleFromFile = fileName
    .replace(/\.txt(?:\.zip)?$/i, '')
    .replace(/[_]+/g, ' ')
    .trim();

  // Если имя файла в формате «Автор - Название.txt», аккуратно разделяем
  let inferredAuthor = 'Текстовое издание';
  let inferredTitle = rawTitleFromFile || 'Без названия';
  const dashSplit = rawTitleFromFile.split(/\s+[—–-]\s+/);
  if (dashSplit.length === 2 && dashSplit[0].length >= 3 && dashSplit[1].length >= 2) {
    inferredAuthor = dashSplit[0].trim();
    inferredTitle = dashSplit[1].trim();
  }

  const lines = normalized.split('\n');
  const blocks: BookBlock[] = [];
  const toc: TocItem[] = [];

  let sectionCounter = 1;
  let currentSectionId = 'sec-1';
  let isFirstParagraph = true;
  let allowDropCapNext = true;
  let blankRun = 0;

  let paragraphBuffer: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length === 0) return;
    const joined = paragraphBuffer.join(' ').replace(/\s+/g, ' ').trim();
    paragraphBuffer = [];
    if (!joined) return;

    // Проверяем, не является ли одиночная короткая строка заголовком главы
    if (joined.length <= 90 && CHAPTER_HEADING_RE.test(joined)) {
      sectionCounter += 1;
      currentSectionId = `sec-${sectionCounter}`;
      const titleIdx = blocks.length;
      blocks.push({
        type: 'title',
        index: titleIdx,
        sectionId: currentSectionId,
        level: 1,
        lines: [[{ type: 'text', text: joined }]],
        plainText: joined,
      });
      toc.push({
        id: currentSectionId,
        title: joined,
        blockIndex: titleIdx,
        level: 1,
        children: [],
      });
      isFirstParagraph = true;
      allowDropCapNext = true;
      return;
    }

    blocks.push({
      type: 'paragraph',
      index: blocks.length,
      sectionId: currentSectionId,
      content: [{ type: 'text', text: joined }],
      isFirstInSection: isFirstParagraph,
      allowDropCap: allowDropCapNext,
      plainText: joined,
    });
    isFirstParagraph = false;
    allowDropCapNext = false;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      blankRun += 1;
      if (blankRun === 2 && blocks.length > 0 && blocks[blocks.length - 1].type !== 'empty-line') {
        blocks.push({
          type: 'empty-line',
          index: blocks.length,
          sectionId: currentSectionId,
          plainText: '',
        });
        isFirstParagraph = true;
      }
      continue;
    }

    blankRun = 0;
    if (/^(?:\*\s*\*\s*\*|—\s*—\s*—|•\s*•\s*•)$/.test(trimmed)) {
      flushParagraph();
      blocks.push({
        type: 'empty-line',
        index: blocks.length,
        sectionId: currentSectionId,
        plainText: '',
      });
      isFirstParagraph = true;
      continue;
    }

    // Если строка начинается с отступа (2+ пробела или табуляция), начинаем новый абзац
    if (/^(?:\t|\s{2,})/.test(rawLine) && paragraphBuffer.length > 0) {
      flushParagraph();
    }

    paragraphBuffer.push(trimmed);
  }
  flushParagraph();

  if (blocks.length === 0) {
    blocks.push({
      type: 'paragraph',
      index: 0,
      sectionId: currentSectionId,
      content: [{ type: 'text', text: 'Пустой текстовый файл.' }],
      isFirstInSection: true,
      plainText: 'Пустой текстовый файл.',
    });
  }

  if (toc.length === 0) {
    toc.push({
      id: 'sec-1',
      title: inferredTitle,
      blockIndex: 0,
      level: 1,
      children: [],
    });
  }

  return {
    meta: {
      title: inferredTitle,
      author: inferredAuthor,
      format: 'txt',
      lang: /[а-яёА-ЯЁ]/.test(normalized) ? 'ru' : 'en',
      totalBlocks: blocks.length,
      encoding,
    },
    content: {
      toc,
      blocks,
      notes: {},
      binaries: {},
    },
  };
}
