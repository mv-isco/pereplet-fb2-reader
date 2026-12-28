import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookPlus, CheckCircle2, X } from 'lucide-react';
import {
  BookContent,
  BookMeta,
  BookmarkItem,
  BookshelfSort,
  HighlightColor,
  HighlightItem,
  LibraryBackupPayload,
  LibraryViewMode,
  ReaderSettings,
  ThemeId,
} from './types/book';
import {
  addBookmark,
  addHighlight,
  deleteBook,
  exportLibraryBackup,
  getAllBooksMeta,
  getBookContentWithUrls,
  getBookMeta,
  getBookmarksForBook,
  getHighlightsForBook,
  importLibraryBackup,
  removeBookmark,
  removeHighlight,
  resetBookProgress,
  saveParsedBook,
  updateBookMetadata,
  updateBookProgress,
  updateHighlightNote,
} from './lib/db';
import { parseAnyBookBuffer } from './lib/bookImporter';
import {
  loadBookshelfSort,
  loadReaderSettings,
  resolveEffectiveTheme,
  saveBookshelfSort,
  saveReaderSettings,
} from './lib/settings';
import { applyThemeToDocument } from './lib/themes';
import { PaperTexture } from './components/PaperTexture';
import { BookMetadataPatch } from './components/BookDetailsModal';
import { BookshelfView } from './components/BookshelfView';
import { ReaderView } from './components/ReaderView';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LaunchQueueFileHandle {
  getFile: () => Promise<File>;
}

interface LaunchQueueParams {
  files?: LaunchQueueFileHandle[];
}

declare global {
  interface Window {
    launchQueue?: {
      setConsumer: (consumer: (params: LaunchQueueParams) => void | Promise<void>) => void;
    };
  }
}

const SUPPORTED_BOOK_EXT = ['.fb2', '.zip', '.epub', '.txt'];

export const App: React.FC = () => {
  const [settings, setSettings] = useState<ReaderSettings>(() => {
    const loaded = loadReaderSettings();
    applyThemeToDocument(resolveEffectiveTheme(loaded));
    return loaded;
  });
  const [sortBy, setSortBy] = useState<BookshelfSort>(() => loadBookshelfSort());
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    null
  );

  const [activeBook, setActiveBook] = useState<{
    meta: BookMeta;
    content: BookContent;
  } | null>(null);
  const revokeUrlsRef = useRef<(() => void) | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const allShelves = useMemo(() => {
    const set = new Set<string>();
    for (const b of books) {
      for (const s of b.shelves ?? []) {
        if (s.trim()) set.add(s.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [books]);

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

  useEffect(() => {
    return () => {
      revokeUrlsRef.current?.();
    };
  }, []);

  const showNotice = useCallback((kind: 'error' | 'success', text: string) => {
    setNotice({ kind, text });
    if (kind === 'success') {
      window.setTimeout(() => {
        setNotice((cur) => (cur?.text === text ? null : cur));
      }, 3600);
    }
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);

  const refreshBooks = useCallback(async () => {
    const list = await getAllBooksMeta();
    setBooks(list);
  }, []);

  useEffect(() => {
    const effective = resolveEffectiveTheme(settings);
    applyThemeToDocument(effective);
    saveReaderSettings(settings);
  }, [settings]);

  useEffect(() => {
    (async () => {
      try {
        await refreshBooks();
      } catch {
        showNotice('error', 'Не удалось открыть локальную библиотеку браузера.');
      } finally {
        setIsLoadingLibrary(false);
      }
    })();
  }, [refreshBooks, showNotice]);

  const handleUpdateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeTheme = useCallback((theme: ThemeId) => {
    setSettings((prev) => ({ ...prev, theme, autoNightTheme: false }));
  }, []);

  const handleChangeViewMode = useCallback((libraryViewMode: LibraryViewMode) => {
    setSettings((prev) => ({ ...prev, libraryViewMode }));
  }, []);

  const handleChangeSort = useCallback((nextSort: BookshelfSort) => {
    setSortBy(nextSort);
    saveBookshelfSort(nextSort);
  }, []);

  const closeActiveBook = useCallback(() => {
    revokeUrlsRef.current?.();
    revokeUrlsRef.current = null;
    setActiveBook(null);
  }, []);

  const openBookById = useCallback(
    async (bookId: string) => {
      try {
        const [meta, contentBundle, bms, hls] = await Promise.all([
          getBookMeta(bookId),
          getBookContentWithUrls(bookId),
          getBookmarksForBook(bookId),
          getHighlightsForBook(bookId),
        ]);
        if (!meta || !contentBundle) {
          showNotice('error', 'Не удалось загрузить содержимое книги.');
          return;
        }
        revokeUrlsRef.current?.();
        revokeUrlsRef.current = contentBundle.revokeUrls;

        await updateBookProgress(bookId, {
          progress: meta.progress,
          currentBlockIndex: meta.currentBlockIndex,
          touchOpenedAt: true,
        });
        setBookmarks(bms);
        setHighlights(hls);
        setActiveBook({
          meta: { ...meta, lastOpenedAt: Date.now() },
          content: contentBundle.content,
        });
      } catch {
        showNotice('error', 'Произошла ошибка при открытии книги.');
      }
    },
    [showNotice]
  );

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[], autoOpenSingle = false) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsImporting(true);
      setNotice(null);
      let lastImportedId: string | null = null;

      try {
        for (const file of files) {
          const lower = file.name.toLowerCase();
          if (!SUPPORTED_BOOK_EXT.some((ext) => lower.endsWith(ext))) {
            throw new Error(
              `Формат файла «${file.name}» не поддерживается. Выберите .fb2, .fb2.zip, .epub или .txt.`
            );
          }
          const buffer = await file.arrayBuffer();
          const parsed = await parseAnyBookBuffer(buffer, file.name);
          const savedMeta = await saveParsedBook(parsed);
          lastImportedId = savedMeta.id;
        }
        await refreshBooks();

        if (files.length === 1 && lastImportedId && (activeBook || autoOpenSingle)) {
          await openBookById(lastImportedId);
        }
      } catch (err) {
        showNotice(
          'error',
          err instanceof Error
            ? err.message
            : 'Не удалось прочитать файл книги. Проверьте целостность файла.'
        );
      } finally {
        setIsImporting(false);
      }
    },
    [refreshBooks, activeBook, openBookById, showNotice]
  );

  // Открытие книг двойным кликом из Проводника ОС (PWA File Handling API)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.launchQueue) return;
    window.launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams.files || launchParams.files.length === 0) return;
      const loadedFiles: File[] = [];
      for (const handle of launchParams.files) {
        try {
          loadedFiles.push(await handle.getFile());
        } catch {
          // ignore inaccessible handle
        }
      }
      if (loadedFiles.length > 0) {
        await handleImportFiles(loadedFiles, true);
      }
    });
  }, [handleImportFiles]);

  const handleLoadSampleBook = useCallback(async () => {
    setIsImporting(true);
    setNotice(null);
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}sample.fb2`);
      if (!resp.ok) {
        throw new Error('Не удалось загрузить демонстрационную книгу.');
      }
      const buffer = await resp.arrayBuffer();
      const parsed = await parseAnyBookBuffer(buffer, 'sample.fb2');
      await saveParsedBook(parsed);
      await refreshBooks();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Ошибка загрузки демонстрационной книги.'
      );
    } finally {
      setIsImporting(false);
    }
  }, [refreshBooks, showNotice]);

  const handleUpdateBookMetadata = useCallback(
    async (bookId: string, patch: BookMetadataPatch) => {
      const updated = await updateBookMetadata(bookId, patch);
      if (updated && activeBook?.meta.id === bookId) {
        setActiveBook((prev) => (prev ? { ...prev, meta: updated } : null));
      }
      await refreshBooks();
    },
    [activeBook, refreshBooks]
  );

  const handleResetBookProgress = useCallback(
    async (bookId: string) => {
      await resetBookProgress(bookId);
      await refreshBooks();
      showNotice('success', 'Прогресс чтения сброшен к началу книги.');
    },
    [refreshBooks, showNotice]
  );

  const handleDeleteBook = useCallback(
    async (bookId: string) => {
      await deleteBook(bookId);
      if (activeBook?.meta.id === bookId) {
        closeActiveBook();
      }
      await refreshBooks();
    },
    [activeBook, closeActiveBook, refreshBooks]
  );

  const handleBackToShelf = useCallback(async () => {
    closeActiveBook();
    await refreshBooks();
  }, [closeActiveBook, refreshBooks]);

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

  const handleAddHighlight = useCallback(
    async (data: {
      blockIndex: number;
      sectionTitle: string;
      text: string;
      note?: string;
      color: HighlightColor;
    }) => {
      if (!activeBook) return;
      await addHighlight({
        bookId: activeBook.meta.id,
        ...data,
      });
      const updated = await getHighlightsForBook(activeBook.meta.id);
      setHighlights(updated);
      showNotice(
        'success',
        data.note ? 'Цитата и заметка сохранены.' : 'Цитата отмечена в конспекте.'
      );
    },
    [activeBook, showNotice]
  );

  const handleUpdateHighlightNote = useCallback(
    async (id: string, note: string) => {
      if (!activeBook) return;
      await updateHighlightNote(id, note);
      const updated = await getHighlightsForBook(activeBook.meta.id);
      setHighlights(updated);
    },
    [activeBook]
  );

  const handleRemoveHighlight = useCallback(
    async (id: string) => {
      if (!activeBook) return;
      await removeHighlight(id);
      const updated = await getHighlightsForBook(activeBook.meta.id);
      setHighlights(updated);
    },
    [activeBook]
  );

  const handleExportBackup = useCallback(async () => {
    try {
      const payload = await exportLibraryBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `chitalnya-backup-${dateStr}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showNotice('success', 'Резервная копия прогресса, полок, закладок и цитат сохранена.');
    } catch {
      showNotice('error', 'Не удалось сформировать резервную копию.');
    }
  }, [showNotice]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as LibraryBackupPayload;
        if (!parsed || parsed.version !== 1) {
          throw new Error('Неверный формат файла резервной копии.');
        }
        const count = await importLibraryBackup(parsed);
        await refreshBooks();
        showNotice('success', `Восстановлены данные для ${count} кн. из резервной копии.`);
      } catch (err) {
        showNotice(
          'error',
          err instanceof Error ? err.message : 'Ошибка чтения резервной копии.'
        );
      }
    },
    [refreshBooks, showNotice]
  );

  // Глобальный Drag-and-Drop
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
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDraggingFile(false);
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

  const effectiveTheme = resolveEffectiveTheme(settings);

  return (
    <>
      <PaperTexture />

      {activeBook ? (
        <ReaderView
          key={activeBook.meta.id}
          meta={activeBook.meta}
          content={activeBook.content}
          allShelves={allShelves}
          settings={{ ...settings, theme: effectiveTheme }}
          bookmarks={bookmarks}
          highlights={highlights}
          onBackToShelf={handleBackToShelf}
          onUpdateSettings={handleUpdateSettings}
          onUpdateBookMetadata={handleUpdateBookMetadata}
          onSaveProgress={handleSaveProgress}
          onResetProgress={handleResetBookProgress}
          onDeleteBook={handleDeleteBook}
          onAddBookmark={handleAddBookmark}
          onRemoveBookmark={handleRemoveBookmark}
          onAddHighlight={handleAddHighlight}
          onUpdateHighlightNote={handleUpdateHighlightNote}
          onRemoveHighlight={handleRemoveHighlight}
        />
      ) : (
        <BookshelfView
          books={books}
          allShelves={allShelves}
          isLoading={isLoadingLibrary}
          isImporting={isImporting}
          theme={effectiveTheme}
          sortBy={sortBy}
          viewMode={settings.libraryViewMode}
          canInstallPwa={Boolean(installPrompt)}
          onInstallPwa={handleInstallPwa}
          onChangeTheme={handleChangeTheme}
          onChangeSort={handleChangeSort}
          onChangeViewMode={handleChangeViewMode}
          onSelectBook={openBookById}
          onImportFiles={(files) => handleImportFiles(files, false)}
          onLoadSampleBook={handleLoadSampleBook}
          onUpdateBookMetadata={handleUpdateBookMetadata}
          onResetBookProgress={handleResetBookProgress}
          onDeleteBook={handleDeleteBook}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
        />
      )}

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
              Поддерживаются форматы .fb2, .fb2.zip, .epub и .txt
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className="fixed bottom-5 left-1/2 z-[85] flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 rounded-2xl border border-paper-borderStrong bg-paper-elevated p-4 shadow-floating"
        >
          {notice.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-paper-accent" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-paper-accent" />
          )}
          <p className="flex-1 text-sm leading-relaxed text-paper-text">{notice.text}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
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
