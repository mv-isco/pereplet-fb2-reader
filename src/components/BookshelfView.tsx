import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Download,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BookMeta, BookshelfSort, ThemeId } from '../types/book';
import { THEMES } from '../lib/themes';
import { BookCover } from './BookCover';

interface BookshelfViewProps {
  books: BookMeta[];
  isLoading: boolean;
  isImporting: boolean;
  theme: ThemeId;
  sortBy: BookshelfSort;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeSort: (sort: BookshelfSort) => void;
  onSelectBook: (bookId: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
  onLoadSampleBook: () => void;
  onDeleteBook: (bookId: string) => Promise<void>;
}

function pluralizeBooks(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} книга`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} книги`;
  return `${count} книг`;
}

export const BookshelfView: React.FC<BookshelfViewProps> = ({
  books,
  isLoading,
  isImporting,
  theme,
  sortBy,
  canInstallPwa,
  onInstallPwa,
  onChangeTheme,
  onChangeSort,
  onSelectBook,
  onImportFiles,
  onLoadSampleBook,
  onDeleteBook,
}) => {
  const [query, setQuery] = useState('');
  const [bookToDelete, setBookToDelete] = useState<BookMeta | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredBooks = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const list = trimmed
      ? books.filter(
          (b) =>
            b.title.toLowerCase().includes(trimmed) ||
            b.author.toLowerCase().includes(trimmed) ||
            (b.sequenceName && b.sequenceName.toLowerCase().includes(trimmed))
        )
      : [...books];

    list.sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title, 'ru');
      }
      if (sortBy === 'author') {
        return a.author.localeCompare(b.author, 'ru') || a.title.localeCompare(b.title, 'ru');
      }
      return b.lastOpenedAt - a.lastOpenedAt;
    });

    return list;
  }, [books, query, sortBy]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-paper-bg text-paper-text transition-colors duration-300">
      <input
        ref={fileInputRef}
        type="file"
        accept=".fb2,.zip,.fb2.zip,application/x-fictionbook+xml,application/zip"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* Шапка библиотеки */}
      <header className="border-b border-paper-border bg-paper-bg/85 backdrop-blur-md sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper-panel text-paper-accent shadow-warm">
              <BookOpen className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div>
              <h1 className="font-literata text-xl font-semibold tracking-[-0.015em] text-paper-text sm:text-2xl">
                Переплёт
              </h1>
              <p className="text-xs text-paper-muted">
                Домашняя книжная полка · {pluralizeBooks(books.length)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Переключатель 4 тем */}
            <div
              className="flex items-center gap-1.5 rounded-full bg-paper-panel p-1.5 shadow-warm"
              role="radiogroup"
              aria-label="Цветовая тема"
            >
              {THEMES.map((t) => {
                const active = t.id === theme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={`Тема: ${t.name}`}
                    onClick={() => onChangeTheme(t.id)}
                    className={`relative h-6 w-6 rounded-full transition-transform duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-paper-accent ${
                      active ? 'scale-110 ring-2 ring-paper-accent' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: t.bg,
                      boxShadow: 'inset 0 0 0 1px rgba(120, 100, 80, 0.28)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: t.accent }}
                    />
                  </button>
                );
              })}
            </div>

            {canInstallPwa && onInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                title="Установить читалку как отдельную программу"
                className="inline-flex items-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-panel px-3.5 py-2.5 text-sm font-medium text-paper-text shadow-warm transition-colors hover:bg-paper-hover"
              >
                <Download className="h-4 w-4 text-paper-accent" />
                <span className="hidden sm:inline">Установить</span>
              </button>
            )}

            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-paper-accent px-4 py-2.5 text-sm font-medium text-paper-accentText shadow-warm transition-all duration-200 hover:brightness-105 active:scale-[0.98] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-paper-accent focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              <span>{isImporting ? 'Добавляем…' : 'Добавить книгу'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        {/* Панель поиска и сортировки */}
        {books.length > 0 && (
          <div className="mb-9 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-paper-muted"
                strokeWidth={1.9}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по названию, автору или серии…"
                aria-label="Поиск по библиотеке"
                className="w-full rounded-xl border border-paper-border bg-paper-panel py-2.5 pl-10 pr-9 text-sm text-paper-text placeholder:text-paper-muted transition-colors focus:border-paper-accent focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Очистить поиск"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-paper-muted hover:bg-paper-hover hover:text-paper-text"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 self-start sm:self-auto">
              <ArrowUpDown className="h-4 w-4 text-paper-muted" strokeWidth={1.8} />
              <label htmlFor="bookshelf-sort" className="text-xs text-paper-muted">
                Сортировка:
              </label>
              <select
                id="bookshelf-sort"
                value={sortBy}
                onChange={(e) => onChangeSort(e.target.value as BookshelfSort)}
                className="rounded-xl border border-paper-border bg-paper-panel px-3 py-2 text-sm text-paper-text transition-colors focus:border-paper-accent focus:outline-none cursor-pointer"
              >
                <option value="recent">Недавние</option>
                <option value="title">По названию</option>
                <option value="author">По автору</option>
              </select>
            </div>
          </div>
        )}

        {/* Состояние загрузки */}
        {isLoading ? (
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="animate-pulse">
                <div className="aspect-[2/3] w-full rounded-xl bg-paper-panel" />
                <div className="mt-3 h-4 w-4/5 rounded bg-paper-panel" />
                <div className="mt-2 h-3 w-1/2 rounded bg-paper-panel" />
              </div>
            ))}
          </div>
        ) : books.length === 0 ? (
          /* Уютное пустое состояние библиотеки */
          <div className="mx-auto my-8 max-w-xl rounded-2xl border border-paper-border bg-paper-panel/75 p-8 text-center shadow-warm sm:p-12">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-paper-bg text-paper-accent shadow-warm">
              <BookOpen className="h-7 w-7" strokeWidth={1.7} />
            </div>
            <h2 className="font-literata text-2xl font-semibold text-paper-text">
              Ваша книжная полка пока ждёт первых изданий
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-paper-muted">
              Перетащите сюда любой файл <code className="font-medium text-paper-text">.fb2</code>{' '}
              или <code className="font-medium text-paper-text">.fb2.zip</code> прямо из проводника,
              либо выберите книгу на компьютере. Все книги хранятся локально и доступны без
              интернета.
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-paper-accent px-5 py-3 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105 sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                <span>Выбрать файл .fb2 / .fb2.zip</span>
              </button>
              <button
                type="button"
                onClick={onLoadSampleBook}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-bg px-5 py-3 text-sm font-medium text-paper-text transition-colors hover:bg-paper-hover sm:w-auto"
              >
                <Sparkles className="h-4 w-4 text-paper-accent" />
                <span>Открыть демонстрационную книгу</span>
              </button>
            </div>
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="my-12 rounded-2xl border border-paper-border bg-paper-panel/60 p-10 text-center">
            <p className="font-literata text-lg text-paper-text">
              По запросу «{query}» книг на полке не нашлось
            </p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-3 text-sm font-medium text-paper-accent hover:underline"
            >
              Показать все книги
            </button>
          </div>
        ) : (
          /* Сетка книг на полке */
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filteredBooks.map((book) => {
              const percent = Math.round((book.progress || 0) * 100);
              return (
                <article
                  key={book.id}
                  className="group relative flex flex-col"
                >
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onSelectBook(book.id)}
                      className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-paper-accent rounded-xl"
                      aria-label={`Открыть книгу «${book.title}»`}
                    >
                      <BookCover
                        book={book}
                        className="group-hover:-translate-y-1.5 group-focus-within:-translate-y-1"
                      />
                    </button>

                    {/* Кнопка удаления книги */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setBookToDelete(book);
                      }}
                      title="Удалить книгу с полки"
                      aria-label={`Удалить книгу «${book.title}»`}
                      className="absolute right-2.5 top-2.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-paper-elevated/90 text-paper-muted opacity-0 shadow-warm backdrop-blur-sm transition-all duration-200 hover:bg-paper-accent hover:text-paper-accentText group-hover:opacity-100 focus:opacity-100 focus:outline-none"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Название, автор и тонкая полоска прогресса */}
                  <div className="mt-3.5 flex flex-1 flex-col justify-between">
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectBook(book.id)}
                        className="text-left focus:outline-none"
                      >
                        <h2 className="font-literata text-[15px] font-medium leading-snug text-paper-text transition-colors group-hover:text-paper-accent line-clamp-2">
                          {book.title}
                        </h2>
                      </button>
                      <p className="mt-1 text-xs text-paper-muted line-clamp-1">{book.author}</p>
                    </div>

                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-paper-muted tabular-nums mb-1">
                        <span>
                          {percent === 0
                            ? 'Новая'
                            : percent >= 99
                              ? 'Прочитано'
                              : 'Прогресс'}
                        </span>
                        <span>{percent}%</span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-paper-borderStrong">
                        <div
                          className="h-full rounded-full bg-paper-accent transition-all duration-300"
                          style={{ width: `${Math.max(percent > 0 ? 3 : 0, percent)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Диалог подтверждения удаления */}
      {bookToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--backdrop)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-book-title"
          onClick={() => setBookToDelete(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-paper-border bg-paper-elevated p-6 shadow-floating"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-book-title"
              className="font-literata text-lg font-semibold text-paper-text"
            >
              Убрать книгу с полки?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-paper-muted">
              Книга <span className="font-medium text-paper-text">«{bookToDelete.title}»</span>,
              сохранённая позиция чтения и все закладки к ней будут удалены из памяти браузера.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setBookToDelete(null)}
                className="rounded-xl border border-paper-border bg-paper-panel px-4 py-2 text-sm font-medium text-paper-text transition-colors hover:bg-paper-hover"
              >
                Оставить
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = bookToDelete.id;
                  setBookToDelete(null);
                  await onDeleteBook(targetId);
                }}
                className="rounded-xl bg-paper-accent px-4 py-2 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105"
              >
                Удалить книгу
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
