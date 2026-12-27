import { BookMeta, HighlightItem, ThemeId } from '../types/book';
import { THEMES } from './themes';
import { stripSoftHyphens } from './ruHyphenator';

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Генерирует и скачивает эстетичную книжную PNG-открытку с цитатой в текущей теме бумаги.
 */
export function downloadQuoteCardPng(options: {
  quote: string;
  bookTitle: string;
  author: string;
  sectionTitle?: string;
  themeId: ThemeId;
}): void {
  const palette = THEMES.find((t) => t.id === options.themeId) ?? THEMES[0];
  const cleanQuote = stripSoftHyphens(options.quote).trim();
  const truncatedQuote =
    cleanQuote.length > 460 ? `${cleanQuote.slice(0, 457).trimEnd()}…` : cleanQuote;

  const width = 1080;
  const paddingX = 116;
  const innerWidth = width - paddingX * 2;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const quoteFont = 'italic 36px Literata, Georgia, serif';
  ctx.font = quoteFont;
  const quoteLines = wrapCanvasLines(ctx, `«${truncatedQuote}»`, innerWidth);
  const lineHeight = 56;
  const height = Math.max(640, 320 + quoteLines.length * lineHeight);

  canvas.width = width;
  canvas.height = height;

  // Бумажный фон
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Тонкая издательская рамка
  ctx.strokeStyle = palette.isDark
    ? 'rgba(221, 211, 197, 0.14)'
    : 'rgba(44, 36, 30, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, width - 88, height - 88);

  // Верхняя акцентная линейка
  ctx.fillStyle = palette.accent;
  ctx.fillRect(paddingX, 112, 64, 3);

  // Текст цитаты
  ctx.font = quoteFont;
  ctx.fillStyle = palette.text;
  ctx.textBaseline = 'top';
  let y = 152;
  for (const line of quoteLines) {
    ctx.fillText(line, paddingX, y);
    y += lineHeight;
  }

  // Автор и книга внизу
  const footerY = height - 148;
  ctx.fillStyle = palette.accent;
  ctx.font = '600 24px "Golos Text", sans-serif';
  ctx.fillText(options.author, paddingX, footerY);

  ctx.fillStyle = palette.muted;
  ctx.font = '400 21px Literata, Georgia, serif';
  const subLine = options.sectionTitle
    ? `${options.bookTitle} · ${options.sectionTitle}`
    : options.bookTitle;
  const cleanSub = subLine.length > 68 ? `${subLine.slice(0, 65)}…` : subLine;
  ctx.fillText(cleanSub, paddingX, footerY + 36);

  const link = document.createElement('a');
  const slug = options.bookTitle
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  link.download = `цитата-${slug || 'переплет'}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * Экспортирует все выделенные цитаты и заметки книги в аккуратный Markdown-конспект (.md).
 */
export function downloadHighlightsMarkdown(
  book: Pick<BookMeta, 'title' | 'author'>,
  highlights: HighlightItem[]
): void {
  const lines: string[] = [
    `# ${book.title}`,
    `**Автор:** ${book.author}`,
    `*Конспект экспортирован из читалки «Переплёт»*`,
    '',
    '---',
    '',
  ];

  for (const h of highlights) {
    lines.push(`### ${h.sectionTitle}`);
    lines.push(`> «${stripSoftHyphens(h.text)}»`);
    if (h.note && h.note.trim()) {
      lines.push('');
      lines.push(`**Заметка:** ${stripSoftHyphens(h.note.trim())}`);
    }
    lines.push('');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${book.title.replace(/[\\/:*?"<>|]/g, '').trim() || 'конспект'} — цитаты.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
