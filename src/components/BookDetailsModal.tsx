import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  FileText,
  ImagePlus,
  Pencil,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { BookMeta } from '../types/book';
import { useFocusTrap } from '../lib/useFocusTrap';
import { BookCover } from './BookCover';

export interface BookMetadataPatch {
  title?: string;
  author?: string;
  sequenceName?: string;
  sequenceNumber?: string;
  annotation?: string;
  coverDataUrl?: string;
  shelves?: string[];
}

interface BookDetailsModalProps {
  book: BookMeta;
  allShelves?: string[];
  isInsideReader?: boolean;
  onOpenBook?: (bookId: string) => void;
  onUpdateMetadata?: (bookId: string, patch: BookMetadataPatch) => Promise<void>;
  onResetProgress: (bookId: string) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onFilterSeries?: (seriesName: string) => void;
  onClose: () => void;
}

const SUGGESTED_SHELVES = ['Любимое', 'Классика', 'В дорогу', 'На вечер'];

export function estimateReadingMinutes(wordCount?: number, progress = 0): number {
  const totalWords = wordCount && wordCount > 0 ? wordCount : 450;
  const remainingWords = Math.max(0, totalWords * (1 - Math.min(1, progress)));
  return Math.max(1, Math.round(remainingWords / 210));
}

async function resizeCoverFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Некорректный файл изображения'));
      img.onload = () => {
        const maxW = 540;
        const maxH = 810;
        const ratio = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const BookDetailsModal: React.FC<BookDetailsModalProps> = ({
  book,
  allShelves = [],
  isInsideReader = false,
  onOpenBook,
  onUpdateMetadata,
  onResetProgress,
  onDeleteBook,
  onFilterSeries,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // Поля редактирования метаданных
  const [draftTitle, setDraftTitle] = useState(book.title);
  const [draftAuthor, setDraftAuthor] = useState(book.author);
  const [draftSeries, setDraftSeries] = useState(book.sequenceName || '');
  const [draftSeriesNum, setDraftSeriesNum] = useState(book.sequenceNumber || '');
  const [draftAnnotation, setDraftAnnotation] = useState(book.annotation || '');
  const [draftCover, setDraftCover] = useState<string | undefined>(book.coverDataUrl);

  // Полки (коллекции)
  const [shelves, setShelves] = useState<string[]>(book.shelves ?? []);
  const [newShelfName, setNewShelfName] = useState('');
  const [addingShelf, setAddingShelf] = useState(false);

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

  const availableShelves = Array.from(
    new Set([...SUGGESTED_SHELVES, ...allShelves, ...shelves])
  );

  const toggleShelf = async (shelfName: string) => {
    const next = shelves.includes(shelfName)
      ? shelves.filter((s) => s !== shelfName)
      : [...shelves, shelfName];
    setShelves(next);
    await onUpdateMetadata?.(book.id, { shelves: next });
  };

  const handleCreateShelf = async () => {
    const clean = newShelfName.trim();
    if (!clean) return;
    if (!shelves.includes(clean)) {
      const next = [...shelves, clean];
      setShelves(next);
      await onUpdateMetadata?.(book.id, { shelves: next });
    }
    setNewShelfName('');
    setAddingShelf(false);
  };

  const handleSaveEdits = async () => {
    await onUpdateMetadata?.(book.id, {
      title: draftTitle.trim() || book.title,
      author: draftAuthor.trim() || book.author,
      sequenceName: draftSeries.trim() || undefined,
      sequenceNumber: draftSeriesNum.trim() || undefined,
      annotation: draftAnnotation.trim() || undefined,
      coverDataUrl: draftCover,
    });
    setIsEditing(false);
  };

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
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              const resized = await resizeCoverFile(file);
              setDraftCover(resized);
              if (!isEditing) {
                await onUpdateMetadata?.(book.id, { coverDataUrl: resized });
              }
              e.target.value = '';
            }
          }}
        />

        <div className="absolute right-4 top-4 flex items-center gap-1">
          {onUpdateMetadata && !isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              aria-label="Редактировать сведения и обложку"
              title="Изменить название, автора и обложку"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
            >
              <Pencil className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку книги"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isEditing ? (
          <>
            <div className="flex flex-col gap-6 sm:flex-row">
              <div className="mx-auto w-32 shrink-0 sm:mx-0 sm:w-36">
                <BookCover
                  book={{
                    ...book,
                    coverDataUrl: draftCover,
                  }}
                />
                {onUpdateMetadata && (
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1 text-[11px] font-medium text-paper-muted transition-colors hover:bg-paper-panel hover:text-paper-text"
                  >
                    <ImagePlus className="h-3 w-3 text-paper-accent" />
                    <span>Сменить обложку</span>
                  </button>
                )}
              </div>

              <div className="min-w-0 flex-1 sm:pr-14">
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
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-y border-paper-border py-3 text-xs text-paper-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-paper-accent" />
                    <span>
                      {approxPaperPages} бум. стр. ({words.toLocaleString('ru-RU')} сл.)
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-paper-accent" />
                    <span>{formatDuration(totalMinutes)} чтения</span>
                  </span>
                  <span className="uppercase tracking-wide opacity-80">
                    {(book.format || 'fb2').toUpperCase()} · {book.encoding || 'utf-8'}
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

            {/* Пользовательские полки (коллекции) */}
            {onUpdateMetadata && (
              <div className="mt-5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-paper-muted">
                  <Tag className="h-3.5 w-3.5 text-paper-accent" />
                  <span>Полки в библиотеке</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {availableShelves.map((sh) => {
                    const active = shelves.includes(sh);
                    return (
                      <button
                        key={sh}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleShelf(sh)}
                        className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-paper-accent text-paper-accentText'
                            : 'border border-paper-border bg-paper-panel text-paper-muted hover:text-paper-text'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        <span>{sh}</span>
                      </button>
                    );
                  })}

                  {!addingShelf ? (
                    <button
                      type="button"
                      onClick={() => setAddingShelf(true)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-dashed border-paper-borderStrong px-2.5 py-1 text-xs text-paper-muted hover:text-paper-text"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Своя полка</span>
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleCreateShelf();
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={newShelfName}
                        onChange={(e) => setNewShelfName(e.target.value)}
                        placeholder="Название…"
                        className="h-8 w-28 rounded-xl border border-paper-accent bg-paper-panel px-2.5 text-xs text-paper-text focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="h-8 rounded-xl bg-paper-accent px-2.5 text-xs font-medium text-paper-accentText"
                      >
                        ОК
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* Аннотация */}
            {book.annotation && (
              <div className="mt-5 rounded-2xl bg-paper-panel/70 p-4 sm:p-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-paper-muted">
                  Аннотация издания
                </h3>
                <p className="whitespace-pre-line font-literata text-sm leading-relaxed text-paper-text">
                  {book.annotation}
                </p>
              </div>
            )}
          </>
        ) : (
          /* Форма редактирования метаданных и обложки */
          <div className="space-y-3.5 pr-2">
            <h2
              id="book-passport-title"
              className="font-literata text-lg font-semibold text-paper-text"
            >
              Редактирование карточки книги
            </h2>

            <div className="flex items-center gap-4">
              <div className="w-20 shrink-0">
                <BookCover
                  book={{
                    title: draftTitle || book.title,
                    author: draftAuthor || book.author,
                    coverDataUrl: draftCover,
                    sequenceName: draftSeries || undefined,
                    sequenceNumber: draftSeriesNum || undefined,
                    year: book.year,
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-paper-borderStrong bg-paper-panel px-3 py-1.5 text-xs font-medium text-paper-text hover:bg-paper-hover"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-paper-accent" />
                  <span>Загрузить обложку</span>
                </button>
                {draftCover && (
                  <button
                    type="button"
                    onClick={() => setDraftCover(undefined)}
                    className="min-h-[38px] rounded-xl px-3 py-1.5 text-xs text-paper-muted hover:bg-paper-panel hover:text-paper-text"
                  >
                    Тканевый переплёт
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-paper-muted">
                Название книги
              </label>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-paper-border bg-paper-panel px-3 text-sm text-paper-text focus:border-paper-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-paper-muted">Автор</label>
              <input
                type="text"
                value={draftAuthor}
                onChange={(e) => setDraftAuthor(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-paper-border bg-paper-panel px-3 text-sm text-paper-text focus:border-paper-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-medium text-paper-muted">Серия</label>
                <input
                  type="text"
                  value={draftSeries}
                  onChange={(e) => setDraftSeries(e.target.value)}
                  placeholder="Необязательно"
                  className="min-h-[40px] w-full rounded-xl border border-paper-border bg-paper-panel px-3 text-sm text-paper-text focus:border-paper-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-paper-muted">№</label>
                <input
                  type="text"
                  value={draftSeriesNum}
                  onChange={(e) => setDraftSeriesNum(e.target.value)}
                  placeholder="1"
                  className="min-h-[40px] w-full rounded-xl border border-paper-border bg-paper-panel px-3 text-sm text-paper-text focus:border-paper-accent focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-paper-muted">Аннотация</label>
              <textarea
                rows={3}
                value={draftAnnotation}
                onChange={(e) => setDraftAnnotation(e.target.value)}
                className="w-full resize-none rounded-xl border border-paper-border bg-paper-panel p-3 text-sm text-paper-text focus:border-paper-accent focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="min-h-[40px] rounded-xl px-4 text-xs font-medium text-paper-muted hover:bg-paper-panel hover:text-paper-text"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSaveEdits}
                className="min-h-[40px] rounded-xl bg-paper-accent px-5 text-xs font-medium text-paper-accentText shadow-warm"
              >
                Сохранить изменения
              </button>
            </div>
          </div>
        )}

        {/* Действия внизу */}
        {!isEditing && (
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
        )}
      </div>
    </div>
  );
};
