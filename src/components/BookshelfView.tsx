import React, { useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  BarChart3,
  BookOpen,
  Clock,
  Download,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import {
  BookMeta,
  BookshelfSort,
  LibraryFilter,
  LibraryViewMode,
  ThemeId,
} from '../types/book';
import { THEMES } from '../lib/themes';
import { BookCover } from './BookCover';
import {
  BookDetailsModal,
  BookMetadataPatch,
  estimateReadingMinutes,
} from './BookDetailsModal';
import { ReadingStatsModal } from './ReadingStatsModal';

interface BookshelfViewProps {
  books: BookMeta[];
  allShelves: string[];
  isLoading: boolean;
  isImporting: boolean;
  theme: ThemeId;
  sortBy: BookshelfSort;
  viewMode: LibraryViewMode;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeSort: (sort: BookshelfSort) => void;
  onChangeViewMode: (mode: LibraryViewMode) => void;
  onSelectBook: (bookId: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
  onLoadSampleBook: () => void;
  onUpdateBookMetadata: (bookId: string, patch: BookMetadataPatch) => Promise<void>;
  onResetBookProgress: (bookId: string) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<void>;
}

function pluralizeBooks(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} издание`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} издания`;
  return `${count} изданий`;
}

const FILTERS: { id: LibraryFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'reading', label: 'Читаю' },
  { id: 'new', label: 'Новые' },
  { id: 'finished', label: 'Прочитано' },
];

const SORTS: { id: BookshelfSort; label: string }[] = [
  { id: 'recent', label: 'Недавние' },
  { id: 'title', label: 'По названию' },
  { id: 'author', label: 'По автору' },
];

export const BookshelfView: React.FC<BookshelfViewProps> = ({
  books,
  allShelves,
  isLoading,
  isImporting,
  theme,
  sortBy,
  viewMode,
  canInstallPwa,
  onInstallPwa,
  onChangeTheme,
  onChangeSort,
  onChangeViewMode,
  onSelectBook,
  onImportFiles,
  onLoadSampleBook,
  onUpdateBookMetadata,
  onResetBookProgress,
  onDeleteBook,
  onExportBackup,
  onImportBackup,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [seriesFilter, setSeriesFilter] = useState<string | null>(null);
  const [shelfFilter, setShelfFilter] = useState<string | null>(null);
  const [inspectedBookId, setInspectedBookId] = useState<string | null>(null);
  const [archiveMenuOpen, setArchiveMenuOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const inspectedBook = useMemo(
    () => books.find((b) => b.id === inspectedBookId) ?? null,
    [books, inspectedBookId]
  );

  const deskBook = useMemo(() => {
    if (books.length === 0) return null;
    const sorted = [...books].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    const activeReading = sorted.find((b) => b.progress > 0 && b.progress < 0.99);
    return activeReading ?? sorted[0];
  }, [books]);

  const filteredBooks = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    let list = books.filter((b) => {
      const p = b.progress || 0;
      if (filter === 'reading' && !(p > 0 && p < 0.99)) return false;
      if (filter === 'new' && p > 0) return false;
      if (filter === 'finished' && p < 0.99) return false;
      if (seriesFilter && b.sequenceName !== seriesFilter) return false;
      if (shelfFilter && !(b.shelves && b.shelves.includes(shelfFilter))) return false;

      if (trimmed) {
        return (
          b.title.toLowerCase().includes(trimmed) ||
          b.author.toLowerCase().includes(trimmed) ||
          Boolean(b.sequenceName && b.sequenceName.toLowerCase().includes(trimmed))
        );
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'ru');
      if (sortBy === 'author') {
        return a.author.localeCompare(b.author, 'ru') || a.title.localeCompare(b.title, 'ru');
      }
      return b.lastOpenedAt - a.lastOpenedAt;
    });

    return list;
  }, [books, query, filter, seriesFilter, shelfFilter, sortBy]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleBackupFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await onImportBackup(file);
      e.target.value = '';
      setArchiveMenuOpen(false);
    }
  };

  const showSpotlight =
    Boolean(deskBook) && !query.trim() && filter === 'all' && !seriesFilter && !shelfFilter;

  return (
    <div className="min-h-screen bg-paper-bg text-paper-text transition-colors duration-300">
      <input
        ref={fileInputRef}
        type="file"
        accept=".fb2,.zip,.fb2.zip,.epub,.txt,application/x-fictionbook+xml,application/epub+zip,application/zip,text/plain"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleBackupFileChange}
      />

      {/* Издательская шапка */}
      <header className="sticky top-0 z-30 border-b border-paper-border bg-paper-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-8 sm:py-4">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}logo.png`}
              alt="Лампа — FB2 Reader"
              width={42}
              height={42}
              className="h-10 w-10 shrink-0 rounded-xl shadow-warm sm:h-11 sm:w-11"
            />
            <div className="flex flex-col">
              <div className="flex items-baseline gap-2.5">
                <h1 className="font-literata text-xl font-semibold leading-tight tracking-[0.05em] text-paper-text sm:text-[23px]">
                  ЛАМПА
                </h1>
                <span className="hidden text-xs text-paper-muted sm:inline">
                  · {pluralizeBooks(books.length)}
                </span>
              </div>
              <span className="text-[10px] font-medium tracking-[0.18em] text-paper-muted">
                FB2 READER
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Темы */}
            <div
              className="flex items-center gap-0.5 rounded-full bg-paper-panel p-1 shadow-warm"
              role="radiogroup"
              aria-label="Освещение и тема бумаги"
            >
              {THEMES.map((t) => {
                const active = t.id === theme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`Тема: ${t.name}`}
                    title={t.name}
                    onClick={() => onChangeTheme(t.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full"
                  >
                    <span
                      className={`relative block h-5 w-5 rounded-full transition-transform ${
                        active ? 'scale-110 ring-2 ring-paper-accent' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor: t.bg,
                        boxShadow: 'inset 0 0 0 1px rgba(120, 100, 80, 0.3)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: t.accent }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Дневник чтения */}
            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              aria-label="Открыть дневник чтения"
              title="Дневник чтения"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
            >
              <BarChart3 className="h-4 w-4" />
            </button>

            {/* Архив резервной копии */}
            {books.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setArchiveMenuOpen((v) => !v)}
                  aria-label="Резервная копия заметок и прогресса"
                  title="Архив заметок и прогресса"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
                >
                  <ArchiveRestore className="h-4 w-4" />
                </button>

                {archiveMenuOpen && (
                  <div
                    className="absolute right-0 top-12 z-40 w-56 rounded-2xl border border-paper-borderStrong bg-paper-elevated p-2 shadow-floating"
                    onMouseLeave={() => setArchiveMenuOpen(false)}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        setArchiveMenuOpen(false);
                        await onExportBackup();
                      }}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-paper-text hover:bg-paper-panel"
                    >
                      <Download className="h-3.5 w-3.5 text-paper-accent" />
                      <span>Сохранить копию (.json)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => backupInputRef.current?.click()}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-paper-text hover:bg-paper-panel"
                    >
                      <Upload className="h-3.5 w-3.5 text-paper-accent" />
                      <span>Восстановить из копии</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {canInstallPwa && onInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                title="Установить читалку на рабочий стол"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-panel px-3.5 py-2 text-xs font-medium text-paper-text shadow-warm transition-colors hover:bg-paper-hover"
              >
                <Download className="h-4 w-4 text-paper-accent" />
                <span className="hidden md:inline">Установить</span>
              </button>
            )}

            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-paper-accent px-4 py-2 text-sm font-medium text-paper-accentText shadow-warm transition-all duration-200 hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              <span>{isImporting ? 'Читаем…' : 'Добавить книгу'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-9">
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
          <div className="mx-auto my-8 max-w-xl rounded-3xl border border-paper-border bg-paper-panel/75 p-8 text-center shadow-warm sm:p-12">
            <img
              src={`${import.meta.env.BASE_URL}logo.png`}
              alt=""
              width={64}
              height={64}
              className="mx-auto mb-4 h-16 w-16 rounded-2xl shadow-warm"
            />
            <h2 className="font-literata text-2xl font-semibold text-paper-text">
              Поставьте первую книгу на полку
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-paper-muted">
              Перетащите сюда файл <code className="font-medium text-paper-text">.fb2</code>,{' '}
              <code className="font-medium text-paper-text">.fb2.zip</code>,{' '}
              <code className="font-medium text-paper-text">.epub</code> или{' '}
              <code className="font-medium text-paper-text">.txt</code> в любой кодировке, либо
              откройте демонстрационную повесть.
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-paper-accent px-5 py-2.5 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105 sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                <span>Выбрать книгу (FB2, EPUB, TXT)</span>
              </button>
              <button
                type="button"
                onClick={onLoadSampleBook}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-bg px-5 py-2.5 text-sm font-medium text-paper-text transition-colors hover:bg-paper-hover sm:w-auto"
              >
                <Sparkles className="h-4 w-4 text-paper-accent" />
                <span>Открыть демонстрационную книгу</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Камерный блок «Сейчас на столе» */}
            {showSpotlight && deskBook && (
              <section
                aria-label="Сейчас на читательском столе"
                className="mb-7 rounded-3xl border border-paper-border bg-paper-panel/65 p-5 shadow-warm sm:p-6"
              >
                <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => onSelectBook(deskBook.id)}
                    aria-label={`Открыть книгу «${deskBook.title}»`}
                    className="mx-auto w-28 shrink-0 transition-transform duration-300 hover:-translate-y-1 sm:mx-0 sm:w-32"
                  >
                    <BookCover book={deskBook} />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-paper-accent">
                      <span className="font-medium">Сейчас на столе</span>
                      {deskBook.sequenceName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => setSeriesFilter(deskBook.sequenceName!)}
                            className="underline decoration-paper-accent/40 underline-offset-4 hover:decoration-paper-accent"
                          >
                            {deskBook.sequenceName}
                            {deskBook.sequenceNumber ? ` №${deskBook.sequenceNumber}` : ''}
                          </button>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1 font-literata text-xl font-semibold leading-snug text-paper-text sm:text-2xl">
                      {deskBook.title}
                    </h2>
                    <p className="mt-1 text-sm text-paper-muted">{deskBook.author}</p>

                    {deskBook.annotation && (
                      <p className="mt-2.5 max-w-2xl font-literata text-sm leading-relaxed text-paper-text/90 line-clamp-2">
                        {deskBook.annotation}
                      </p>
                    )}

                    <div className="mt-3.5 max-w-md">
                      <div className="mb-1.5 flex items-center justify-between text-xs text-paper-muted">
                        <span className="truncate">
                          {deskBook.currentSectionTitle || 'Начало книги'}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 pl-3 tabular-nums">
                          <Clock className="h-3 w-3 text-paper-accent" />
                          <span>
                            ~{estimateReadingMinutes(deskBook.wordCount, deskBook.progress)} мин ·{' '}
                            {Math.round((deskBook.progress || 0) * 100)}%
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-borderStrong">
                        <div
                          className="h-full rounded-full bg-paper-accent transition-all duration-300"
                          style={{
                            width: `${Math.max(
                              deskBook.progress > 0 ? 3 : 0,
                              Math.round((deskBook.progress || 0) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectBook(deskBook.id)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-paper-accent px-5 py-2 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105"
                      >
                        <BookOpen className="h-4 w-4" />
                        <span>
                          {deskBook.progress > 0 && deskBook.progress < 0.99
                            ? 'Продолжить чтение'
                            : 'Начать чтение'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectedBookId(deskBook.id)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-bg px-4 py-2 text-sm font-medium text-paper-text transition-colors hover:bg-paper-hover"
                      >
                        <span>Об издании</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Фильтры, пользовательские полки, поиск, сортировка и переключение Витрина / Список */}
            <div className="mb-7 space-y-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    role="tablist"
                    aria-label="Фильтр книг на полке"
                    className="inline-flex rounded-xl bg-paper-panel p-1"
                  >
                    {FILTERS.map((f) => {
                      const active = filter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setFilter(f.id)}
                          className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-all ${
                            active
                              ? 'bg-paper-elevated text-paper-accent shadow-warm'
                              : 'text-paper-muted hover:text-paper-text'
                          }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Пользовательские полки */}
                  {allShelves.map((sh) => {
                    const active = shelfFilter === sh;
                    return (
                      <button
                        key={sh}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setShelfFilter(active ? null : sh)}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-paper-accent text-paper-accentText'
                            : 'border border-paper-border bg-paper-panel/70 text-paper-muted hover:text-paper-text'
                        }`}
                      >
                        <Tag className="h-3 w-3" />
                        <span>{sh}</span>
                      </button>
                    );
                  })}

                  {seriesFilter && (
                    <button
                      type="button"
                      onClick={() => setSeriesFilter(null)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-paper-accentSoft px-3 text-xs font-medium text-paper-accent"
                    >
                      <span>Серия: {seriesFilter}</span>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Поле поиска */}
                <div className="relative w-full md:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-paper-muted"
                    strokeWidth={1.9}
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Поиск книг и авторов…"
                    aria-label="Поиск по библиотеке"
                    className="min-h-[40px] w-full rounded-xl border border-paper-border bg-paper-panel py-2 pl-10 pr-9 text-sm text-paper-text placeholder:text-paper-muted transition-colors focus:border-paper-accent focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Очистить поиск"
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-paper-muted hover:bg-paper-hover hover:text-paper-text"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Сортировка и переключение Витрина ↔ Список */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-paper-border pb-3 text-xs text-paper-muted">
                <span>Показано: {pluralizeBooks(filteredBooks.length)}</span>

                <div className="flex items-center gap-3">
                  <div
                    role="group"
                    aria-label="Порядок сортировки книг"
                    className="flex items-center gap-1"
                  >
                    <span className="mr-1 hidden sm:inline">Сортировка:</span>
                    {SORTS.map((s) => {
                      const active = sortBy === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onChangeSort(s.id)}
                          className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-paper-panel text-paper-accent'
                              : 'text-paper-muted hover:bg-paper-panel/60 hover:text-paper-text'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Вид библиотеки: Витрина / Список */}
                  <div
                    role="group"
                    aria-label="Вид отображения библиотеки"
                    className="flex items-center rounded-xl bg-paper-panel p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={viewMode === 'grid'}
                      aria-label="Витрина обложек"
                      title="Витрина обложек"
                      onClick={() => onChangeViewMode('grid')}
                      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                        viewMode === 'grid'
                          ? 'bg-paper-elevated text-paper-accent shadow-warm'
                          : 'text-paper-muted hover:text-paper-text'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={viewMode === 'list'}
                      aria-label="Компактный список"
                      title="Компактный список"
                      onClick={() => onChangeViewMode('list')}
                      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                        viewMode === 'list'
                          ? 'bg-paper-elevated text-paper-accent shadow-warm'
                          : 'text-paper-muted hover:text-paper-text'
                      }`}
                    >
                      <List className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {filteredBooks.length === 0 ? (
              <div className="my-12 rounded-3xl border border-paper-border bg-paper-panel/60 p-10 text-center">
                <p className="font-literata text-lg text-paper-text">
                  В этом разделе подходящих книг не нашлось
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                    setSeriesFilter(null);
                    setShelfFilter(null);
                  }}
                  className="mt-3 min-h-[40px] px-3 text-sm font-medium text-paper-accent hover:underline"
                >
                  Показать всю библиотеку
                </button>
              </div>
            ) : viewMode === 'grid' ? (
              /* Витрина обложек */
              <div className="grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 sm:gap-x-7 md:grid-cols-4 lg:grid-cols-5">
                {filteredBooks.map((book) => {
                  const percent = Math.round((book.progress || 0) * 100);
                  return (
                    <article
                      key={book.id}
                      className="group flex flex-col border-b border-paper-border pb-4"
                    >
                      <div className="relative border-b border-paper-borderStrong/70 pb-3">
                        <button
                          type="button"
                          onClick={() => onSelectBook(book.id)}
                          className="block w-full rounded-xl text-left focus:outline-none"
                          aria-label={`Открыть книгу «${book.title}»`}
                        >
                          <BookCover
                            book={book}
                            className="group-hover:-translate-y-1.5"
                          />
                        </button>
                      </div>

                      <div className="mt-3 flex flex-1 flex-col justify-between">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onSelectBook(book.id)}
                              className="text-left focus:outline-none"
                            >
                              <h3 className="font-literata text-[15px] font-medium leading-snug text-paper-text transition-colors group-hover:text-paper-accent line-clamp-2">
                                {book.title}
                              </h3>
                            </button>
                            <p className="mt-1 text-xs text-paper-muted line-clamp-1">
                              {book.author}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setInspectedBookId(book.id)}
                            aria-label={`Об издании «${book.title}»`}
                            title="Аннотация, полки и редактирование"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-panel hover:text-paper-text"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-3">
                          <div className="mb-1 flex items-center justify-between text-[11px] tabular-nums text-paper-muted">
                            <span>
                              {percent === 0
                                ? 'Новая'
                                : percent >= 99
                                  ? 'Прочитано'
                                  : `~${estimateReadingMinutes(book.wordCount, book.progress)} мин`}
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
            ) : (
              /* Компактный реестр списком для больших библиотек */
              <div className="divide-y divide-paper-border rounded-3xl border border-paper-border bg-paper-panel/45">
                {filteredBooks.map((book) => {
                  const percent = Math.round((book.progress || 0) * 100);
                  const words = book.wordCount || Math.max(250, book.totalBlocks * 32);
                  const pages = Math.max(1, Math.round(words / 260));
                  return (
                    <div
                      key={book.id}
                      className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-paper-panel/80 sm:px-5"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBook(book.id)}
                        aria-label={`Открыть книгу «${book.title}»`}
                        className="w-11 shrink-0"
                      >
                        <BookCover book={book} />
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectBook(book.id)}
                            className="truncate text-left font-literata text-base font-medium text-paper-text hover:text-paper-accent"
                          >
                            {book.title}
                          </button>
                          <span className="rounded-md bg-paper-panel px-1.5 py-0.5 text-[10px] font-medium uppercase text-paper-muted">
                            {book.format || 'fb2'}
                          </span>
                          {book.shelves?.map((sh) => (
                            <span
                              key={sh}
                              className="rounded-md bg-paper-accentSoft px-2 py-0.5 text-[10px] font-medium text-paper-accent"
                            >
                              {sh}
                            </span>
                          ))}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-paper-muted">
                          {book.author}
                          {book.sequenceName
                            ? ` · ${book.sequenceName}${
                                book.sequenceNumber ? ` №${book.sequenceNumber}` : ''
                              }`
                            : ''}
                          {` · ${pages} стр.`}
                        </p>
                      </div>

                      <div className="hidden w-32 shrink-0 sm:block">
                        <div className="mb-1 flex justify-between text-[11px] tabular-nums text-paper-muted">
                          <span>
                            {percent === 0 ? 'Новая' : percent >= 99 ? 'Готово' : 'Чтение'}
                          </span>
                          <span>{percent}%</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-paper-borderStrong">
                          <div
                            className="h-full rounded-full bg-paper-accent"
                            style={{ width: `${Math.max(percent > 0 ? 3 : 0, percent)}%` }}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setInspectedBookId(book.id)}
                        aria-label={`Об издании «${book.title}»`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {inspectedBook && (
        <BookDetailsModal
          book={inspectedBook}
          allShelves={allShelves}
          onOpenBook={onSelectBook}
          onUpdateMetadata={onUpdateBookMetadata}
          onResetProgress={onResetBookProgress}
          onDeleteBook={onDeleteBook}
          onFilterSeries={(s) => setSeriesFilter(s)}
          onClose={() => setInspectedBookId(null)}
        />
      )}

      {statsOpen && (
        <ReadingStatsModal books={books} onClose={() => setStatsOpen(false)} />
      )}
    </div>
  );
};
