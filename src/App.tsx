import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookPlus, AlertCircle, X } from 'lucide-react';
import {
  BookContent,
  BookMeta,
  BookmarkItem,
  BookshelfSort,
  ReaderSettings,
  ThemeId,
} from './types/book';
import {
  addBookmark,
  deleteBook,
  getAllBooksMeta,
  getBookContent,
  getBookMeta,
  getBookmarksForBook,
  removeBookmark,
  saveParsedBook,
  updateBookProgress,
} from './lib/db';
import { parseFb2FileBuffer } from './lib/fb2Parser';
import {
  loadBookshelfSort,
  loadReaderSettings,
  saveBookshelfSort,
  saveReaderSettings,
} from './lib/settings';
import { applyThemeToDocument } from './lib/themes';
import { PaperTexture } from './components/PaperTexture';
import { BookshelfView } from './components/BookshelfView';
import { ReaderView } from './components/ReaderView';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<ReaderSettings>(() => {
    const loaded = loadReaderSettings();
    applyThemeToDocument(loaded.theme);
    return loaded;
  });
  const [sortBy, setSortBy] = useState<BookshelfSort>(() => loadBookshelfSort());
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Открытая книга
  const [activeBook, setActiveBook] = useState<{
    meta: BookMeta;
    content: BookContent;
  } | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);

  // Установка PWA в один клик
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  // Глобальный Drag-and-Drop
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);

  const refreshBooks = useCallback(async () => {
    const list = await getAllBooksMeta();
    setBooks(list);
  }, []);

  useEffect(() => {
    applyThemeToDocument(settings.theme);
    saveReaderSettings(settings);
  }, [settings]);

  useEffect(() => {
    (async () => {
      try {
        await refreshBooks();
      } catch {
        setErrorMessage('Не удалось открыть локальную библиотеку браузера.');
      } finally {
        setIsLoadingLibrary(false);
      }
    })();
  }, [refreshBooks]);

  const handleUpdateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeTheme = useCallback((theme: ThemeId) => {
    setSettings((prev) => ({ ...prev, theme }));
  }, []);

  const handleChangeSort = useCallback((nextSort: BookshelfSort) => {
    setSortBy(nextSort);
    saveBookshelfSort(nextSort);
  }, []);

  const openBookById = useCallback(async (bookId: string) => {
    try {
      const [meta, content, bms] = await Promise.all([
        getBookMeta(bookId),
        getBookContent(bookId),
        getBookmarksForBook(bookId),
      ]);
      if (!meta || !content) {
        setErrorMessage('Не удалось загрузить содержимое книги.');
        return;
      }
      await updateBookProgress(bookId, {
        progress: meta.progress,
        currentBlockIndex: meta.currentBlockIndex,
        touchOpenedAt: true,
      });
      setBookmarks(bms);
      setActiveBook({
        meta: { ...meta, lastOpenedAt: Date.now() },
        content,
      });
    } catch {
      setErrorMessage('Произошла ошибка при открытии книги.');
    }
  }, []);

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsImporting(true);
      setErrorMessage(null);
      let lastImportedId: string | null = null;

      try {
        for (const file of files) {
          const lower = file.name.toLowerCase();
          if (!lower.endsWith('.fb2') && !lower.endsWith('.zip')) {
            throw new Error(
              `Файл «${file.name}» не похож на .fb2 или .fb2.zip. Пожалуйста, выберите книгу в формате FB2.`
            );
          }
          const buffer = await file.arrayBuffer();
          const parsed = await parseFb2FileBuffer(buffer, file.name);
          const savedMeta = await saveParsedBook(parsed);
          lastImportedId = savedMeta.id;
        }
        await refreshBooks();

        // Если загружена одна книга во время чтения или пользователь перетащил книгу, остаёмся на полке либо открываем при желании
        if (files.length === 1 && lastImportedId && activeBook) {
          await openBookById(lastImportedId);
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Не удалось прочитать файл книги. Проверьте, что это корректный .fb2 или .fb2.zip.';
        setErrorMessage(message);
      } finally {
        setIsImporting(false);
      }
    },
    [refreshBooks, activeBook, openBookById]
  );

  const handleLoadSampleBook = useCallback(async () => {
    setIsImporting(true);
    setErrorMessage(null);
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}sample.fb2`);
      if (!resp.ok) {
        throw new Error('Не удалось загрузить демонстрационную книгу.');
      }
      const buffer = await resp.arrayBuffer();
      const parsed = await parseFb2FileBuffer(buffer, 'sample.fb2');
      await saveParsedBook(parsed);
      await refreshBooks();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Ошибка загрузки демонстрационной книги.'
      );
    } finally {
      setIsImporting(false);
    }
  }, [refreshBooks]);

  const handleDeleteBook = useCallback(
    async (bookId: string) => {
      await deleteBook(bookId);
      if (activeBook?.meta.id === bookId) {
        setActiveBook(null);
      }
      await refreshBooks();
    },
    [activeBook, refreshBooks]
  );

  const handleBackToShelf = useCallback(async () => {
    setActiveBook(null);
    await refreshBooks();
  }, [refreshBooks]);

  const handleSaveProgress = useCallback(
    async (data: {
      progress: number;
      currentBlockIndex: number;
      currentSectionId?: string;
      currentSectionTitle?: string;
    }) => {
      if (!activeBook) return;
      await updateBookProgress(activeBook.meta.id, data);
    },
    [activeBook]
  );

  const handleAddBookmark = useCallback(
    async (data: {
      blockIndex: number;
      progress: number;
      sectionTitle: string;
      excerpt: string;
    }) => {
      if (!activeBook) return;
      await addBookmark({
        bookId: activeBook.meta.id,
        ...data,
      });
      const updated = await getBookmarksForBook(activeBook.meta.id);
      setBookmarks(updated);
    },
    [activeBook]
  );

  const handleRemoveBookmark = useCallback(
    async (bookmarkId: string) => {
      if (!activeBook) return;
      await removeBookmark(bookmarkId);
      const updated = await getBookmarksForBook(activeBook.meta.id);
      setBookmarks(updated);
    },
    [activeBook]
  );

  // Глобальные обработчики Drag-and-Drop на всё окно
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'));

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingFile(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFile(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void handleImportFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleImportFiles]);

  return (
    <>
      <PaperTexture />

      {activeBook ? (
        <ReaderView
          key={activeBook.meta.id}
          meta={activeBook.meta}
          content={activeBook.content}
          settings={settings}
          bookmarks={bookmarks}
          onBackToShelf={handleBackToShelf}
          onUpdateSettings={handleUpdateSettings}
          onSaveProgress={handleSaveProgress}
          onAddBookmark={handleAddBookmark}
          onRemoveBookmark={handleRemoveBookmark}
        />
      ) : (
        <BookshelfView
          books={books}
          isLoading={isLoadingLibrary}
          isImporting={isImporting}
          theme={settings.theme}
          sortBy={sortBy}
          canInstallPwa={Boolean(installPrompt)}
          onInstallPwa={handleInstallPwa}
          onChangeTheme={handleChangeTheme}
          onChangeSort={handleChangeSort}
          onSelectBook={openBookById}
          onImportFiles={handleImportFiles}
          onLoadSampleBook={handleLoadSampleBook}
          onDeleteBook={handleDeleteBook}
        />
      )}

      {/* Полупрозрачная подсветка зоны сброса Drag-and-Drop */}
      {isDraggingFile && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center p-6 backdrop-blur-sm transition-opacity"
          style={{ backgroundColor: 'var(--backdrop)' }}
        >
          <div className="flex max-w-lg flex-col items-center rounded-3xl border-2 border-dashed border-paper-accent bg-paper-elevated/95 px-10 py-12 text-center shadow-floating">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-paper-accentSoft text-paper-accent">
              <BookPlus className="h-7 w-7" />
            </div>
            <p className="font-literata text-xl font-semibold text-paper-text">
              Отпустите файл, чтобы поставить книгу на полку
            </p>
            <p className="mt-2 text-sm text-paper-muted">
              Поддерживаются форматы .fb2 и .fb2.zip в любой кодировке
            </p>
          </div>
        </div>
      )}

      {/* Ненавязчивое уведомление об ошибке */}
      {errorMessage && (
        <div
          role="alert"
          className="fixed bottom-5 left-1/2 z-[85] flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 rounded-2xl border border-paper-borderStrong bg-paper-elevated p-4 shadow-floating"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-paper-accent" />
          <p className="flex-1 text-sm leading-relaxed text-paper-text">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Закрыть уведомление"
            className="rounded-lg p-1 text-paper-muted hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
};
