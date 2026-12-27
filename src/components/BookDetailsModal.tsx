import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Clock, FileText, RotateCcw, Trash2, X } from 'lucide-react';
import { BookMeta } from '../types/book';
import { useFocusTrap } from '../lib/useFocusTrap';
import { BookCover } from './BookCover';

interface BookDetailsModalProps {
  book: BookMeta;
  isInsideReader?: boolean;
  onOpenBook?: (bookId: string) => void;
  onResetProgress: (bookId: string) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onFilterSeries?: (seriesName: string) => void;
  onClose: () => void;
}

export function estimateReadingMinutes(wordCount?: number, progress = 0): number {
  const totalWords = wordCount && wordCount > 0 ? wordCount : 450;
  const remainingWords = Math.max(0, totalWords * (1 - Math.min(1, progress)));
  return Math.max(1, Math.round(remainingWords / 210));
}

export const BookDetailsModal: React.FC<BookDetailsModalProps> = ({
  book,
  isInsideReader = false,
  onOpenBook,
  onResetProgress,
  onDeleteBook,
  onFilterSeries,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const words = book.wordCount || Math.max(250, book.totalBlocks * 32);
  const approxPaperPages = Math.max(1, Math.round(words / 260));
  const totalMinutes = Math.max(1, Math.round(words / 210));
  const percent = Math.round((book.progress || 0) * 100);

  const formatDuration = (mins: number) => {
    if (mins < 60) return `~${mins} мин`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `~${h} ч ${m} мин` : `~${h} ч`;
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-passport-title"
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-paper-borderStrong bg-paper-elevated p-6 shadow-floating sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть карточку книги"
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col gap-6 sm:flex-row">
          <div className="mx-auto w-32 shrink-0 sm:mx-0 sm:w-36">
            <BookCover book={book} />
          </div>

          <div className="min-w-0 flex-1 pr-6">
            {book.sequenceName && (
              <button
                type="button"
                onClick={() => {
                  if (onFilterSeries && book.sequenceName) {
                    onFilterSeries(book.sequenceName);
                    onClose();
                  }
                }}
                className="mb-2 inline-flex items-center rounded-full bg-paper-accentSoft px-3 py-1 text-xs font-medium text-paper-accent transition-opacity hover:opacity-85"
              >
                {book.sequenceName}
                {book.sequenceNumber ? ` · Выпуск ${book.sequenceNumber}` : ''}
              </button>
            )}

            <h2
              id="book-passport-title"
              className="font-literata text-xl font-semibold leading-snug text-paper-text sm:text-2xl"
            >
              {book.title}
            </h2>
            <p className="mt-1.5 text-sm text-paper-muted">
              {book.author}
              {book.year ? ` · ${book.year}` : ''}
            </p>

            {/* Метрики издания */}
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-y border-paper-border py-3 text-xs text-paper-muted">
              <span className="inline-flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-paper-accent" />
                <span>
                  {approxPaperPages} бум. стр. ({words.toLocaleString('ru-RU')} слов)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-paper-accent" />
                <span>{formatDuration(totalMinutes)} чтения</span>
              </span>
              <span className="uppercase tracking-wide opacity-80">
                {book.encoding || 'utf-8'}
              </span>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-paper-muted">
              <span>Прочитано: {resetDone ? 0 : percent}%</span>
              {book.currentSectionTitle && !resetDone && percent > 0 && (
                <span className="truncate pl-3 italic">{book.currentSectionTitle}</span>
              )}
            </div>
          </div>
        </div>

        {/* Аннотация */}
        {book.annotation && (
          <div className="mt-6 rounded-2xl bg-paper-panel/70 p-4 sm:p-5">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-paper-muted">
              Аннотация издания
            </h3>
            <p className="whitespace-pre-line font-literata text-sm leading-relaxed text-paper-text">
              {book.annotation}
            </p>
          </div>
        )}

        {/* Действия */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-paper-border pt-5">
          {!isInsideReader && onOpenBook ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBook(book.id);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-paper-accent px-5 py-2.5 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105"
            >
              <BookOpen className="h-4 w-4" />
              <span>{percent > 0 && percent < 99 ? 'Продолжить чтение' : 'Открыть книгу'}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {percent > 0 && !resetDone && (
              <button
                type="button"
                onClick={async () => {
                  await onResetProgress(book.id);
                  setResetDone(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-paper-borderStrong bg-paper-panel px-3.5 py-2 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
              >
                <RotateCcw className="h-3.5 w-3.5 text-paper-muted" />
                <span>Сбросить прогресс</span>
              </button>
            )}

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-paper-border bg-paper-panel px-3.5 py-2 text-xs font-medium text-paper-muted transition-colors hover:border-paper-accent hover:text-paper-accent"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Убрать с полки</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-paper-accent/50 bg-paper-accentSoft px-3 py-1.5">
                <span className="text-xs font-medium text-paper-text">Удалить?</span>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteBook(book.id);
                    onClose();
                  }}
                  className="rounded-lg bg-paper-accent px-2.5 py-1 text-xs font-medium text-paper-accentText"
                >
                  Да
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2 py-1 text-xs text-paper-muted hover:text-paper-text"
                >
                  Нет
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
