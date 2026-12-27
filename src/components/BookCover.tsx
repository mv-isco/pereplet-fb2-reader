import React from 'react';
import { BookMeta } from '../types/book';

interface ClothPalette {
  cloth: string;
  spine: string;
  ink: string;
  inkMuted: string;
  rule: string;
}

const CLOTH_PALETTES: ClothPalette[] = [
  {
    // Терракотовый лён
    cloth: '#8C4D34',
    spine: '#733D28',
    ink: '#F2E8D9',
    inkMuted: 'rgba(242, 232, 217, 0.74)',
    rule: 'rgba(242, 232, 217, 0.28)',
  },
  {
    // Оливковое сукно
    cloth: '#535D49',
    spine: '#434C3A',
    ink: '#EDE5D6',
    inkMuted: 'rgba(237, 229, 214, 0.74)',
    rule: 'rgba(237, 229, 214, 0.26)',
  },
  {
    // Тёплая умбра
    cloth: '#6B523E',
    spine: '#574130',
    ink: '#F0E6D7',
    inkMuted: 'rgba(240, 230, 215, 0.74)',
    rule: 'rgba(240, 230, 215, 0.27)',
  },
  {
    // Приглушённый бордовый коленкор
    cloth: '#6E3D3B',
    spine: '#592F2E',
    ink: '#F1E5D8',
    inkMuted: 'rgba(241, 229, 216, 0.74)',
    rule: 'rgba(241, 229, 216, 0.27)',
  },
  {
    // Песочный холст
    cloth: '#CFC0A6',
    spine: '#BCA98C',
    ink: '#33281E',
    inkMuted: 'rgba(51, 40, 30, 0.72)',
    rule: 'rgba(51, 40, 30, 0.24)',
  },
  {
    // Глубокий орех
    cloth: '#4C4037',
    spine: '#3C322A',
    ink: '#EBE1D2',
    inkMuted: 'rgba(235, 225, 210, 0.72)',
    rule: 'rgba(235, 225, 210, 0.26)',
  },
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

interface BookCoverProps {
  book: Pick<
    BookMeta,
    'title' | 'author' | 'coverDataUrl' | 'sequenceName' | 'sequenceNumber' | 'year'
  >;
  className?: string;
}

export const BookCover: React.FC<BookCoverProps> = ({ book, className = '' }) => {
  const palette =
    CLOTH_PALETTES[hashString(`${book.title}::${book.author}`) % CLOTH_PALETTES.length];

  const shortAuthor =
    book.author.length > 36 ? `${book.author.slice(0, 34).trimEnd()}…` : book.author;

  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-r-[12px] rounded-l-[4px] shadow-book select-none transition-transform duration-300 ${className}`}
      style={{
        backgroundColor: palette.cloth,
      }}
    >
      {book.coverDataUrl ? (
        <img
          src={book.coverDataUrl}
          alt={`Обложка книги «${book.title}»`}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <div
          className="relative flex h-full w-full flex-col justify-between p-4 pl-6 sm:p-5 sm:pl-7"
          style={{
            backgroundColor: palette.cloth,
            color: palette.ink,
            backgroundImage: `
              repeating-linear-gradient(
                0deg,
                rgba(246, 241, 231, 0.025) 0px,
                rgba(246, 241, 231, 0.025) 1px,
                transparent 1px,
                transparent 3px
              ),
              repeating-linear-gradient(
                90deg,
                rgba(20, 17, 15, 0.03) 0px,
                rgba(20, 17, 15, 0.03) 1px,
                transparent 1px,
                transparent 3px
              )
            `,
          }}
        >
          {/* Тиснёная переплётная рамка */}
          <div
            className="pointer-events-none absolute inset-2.5 left-5 rounded-[6px]"
            style={{
              border: `1px solid ${palette.rule}`,
            }}
          />

          {/* Автор сверху */}
          <div className="relative z-10 pt-1.5 text-center">
            <p
              className="font-literata text-[11px] leading-snug italic sm:text-xs line-clamp-2"
              style={{ color: palette.inkMuted }}
            >
              {shortAuthor}
            </p>
          </div>

          {/* Название книги в оптическом центре */}
          <div className="relative z-10 my-auto py-2 text-center">
            <div
              className="mx-auto mb-2.5 h-[1px] w-7"
              style={{ backgroundColor: palette.rule }}
            />
            <h3
              className="font-literata text-[15px] font-semibold leading-snug tracking-[-0.01em] sm:text-[16px] line-clamp-4"
              style={{ color: palette.ink }}
            >
              {book.title}
            </h3>
            <div
              className="mx-auto mt-2.5 h-[1px] w-7"
              style={{ backgroundColor: palette.rule }}
            />
          </div>

          {/* Серия или год снизу */}
          <div className="relative z-10 pb-1 text-center">
            {book.sequenceName ? (
              <p
                className="font-literata text-[10px] leading-tight line-clamp-1"
                style={{ color: palette.inkMuted }}
              >
                {book.sequenceName}
                {book.sequenceNumber ? ` · №${book.sequenceNumber}` : ''}
              </p>
            ) : book.year ? (
              <p
                className="font-literata text-[10px] leading-tight"
                style={{ color: palette.inkMuted }}
              >
                {book.year}
              </p>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-1 w-1 rounded-full"
                style={{ backgroundColor: palette.rule }}
              />
            )}
          </div>
        </div>
      )}

      {/* Корешок и переплётная канавка слева */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-4"
        style={{
          background: book.coverDataUrl
            ? 'linear-gradient(90deg, rgba(20,16,12,0.34) 0%, rgba(20,16,12,0.12) 45%, rgba(246,241,231,0.18) 62%, rgba(20,16,12,0.14) 78%, transparent 100%)'
            : `linear-gradient(90deg, ${palette.spine} 0%, ${palette.spine} 58%, rgba(246,241,231,0.14) 72%, rgba(20,16,12,0.16) 86%, transparent 100%)`,
        }}
      />

      {/* Тонкий блик по верхнему и правому краю переплёта */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-r-[12px] rounded-l-[4px]"
        style={{
          boxShadow: 'inset 0 1px 0 rgba(246, 241, 231, 0.16), inset -1px 0 0 rgba(20, 16, 12, 0.12)',
        }}
      />
    </div>
  );
};
