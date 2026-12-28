import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  BookContent,
  BookMeta,
  BookmarkItem,
  HighlightItem,
  LibraryBackupPayload,
  ParsedFb2Book,
  StoredBookContent,
} from '../types/book';

interface PerepletDB extends DBSchema {
  'books-meta': {
    key: string;
    value: BookMeta;
    indexes: {
      'by-lastOpened': number;
    };
  };
  'books-content': {
    key: string;
    value: StoredBookContent;
  };
  bookmarks: {
    key: string;
    value: BookmarkItem;
    indexes: {
      'by-bookId': string;
    };
  };
  highlights: {
    key: string;
    value: HighlightItem;
    indexes: {
      'by-bookId': string;
    };
  };
}

const DB_NAME = 'pereplet-fb2-library';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<PerepletDB>> | null = null;

function getDb(): Promise<IDBPDatabase<PerepletDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PerepletDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('books-meta')) {
          const metaStore = db.createObjectStore('books-meta', { keyPath: 'id' });
          metaStore.createIndex('by-lastOpened', 'lastOpenedAt');
        }
        if (!db.objectStoreNames.contains('books-content')) {
          db.createObjectStore('books-content', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('bookmarks')) {
          const bmStore = db.createObjectStore('bookmarks', { keyPath: 'id' });
          bmStore.createIndex('by-bookId', 'bookId');
        }
        if (!db.objectStoreNames.contains('highlights')) {
          const hlStore = db.createObjectStore('highlights', { keyPath: 'id' });
          hlStore.createIndex('by-bookId', 'bookId');
        }
      },
    });
  }
  return dbPromise;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function dataUrlToBlob(dataUrl: string): Blob | string {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl;
  try {
    const header = dataUrl.slice(5, commaIdx);
    const mime = header.split(';')[0] || 'image/jpeg';
    const base64 = dataUrl.slice(commaIdx + 1);
    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return dataUrl;
  }
}

export async function getAllBooksMeta(): Promise<BookMeta[]> {
  const db = await getDb();
  return db.getAll('books-meta');
}

export async function getBookMeta(id: string): Promise<BookMeta | undefined> {
  const db = await getDb();
  return db.get('books-meta', id);
}

/**
 * Загружает содержимое книги и создаёт легковесные ObjectURL для иллюстраций, хранящихся как Blob.
 * Возвращает также функцию revokeUrls для освобождения памяти при закрытии книги.
 */
export async function getBookContentWithUrls(
  id: string
): Promise<{ content: BookContent; revokeUrls: () => void } | undefined> {
  const db = await getDb();
  const stored = await db.get('books-content', id);
  if (!stored) return undefined;

  const createdUrls: string[] = [];
  const resolvedBinaries: Record<string, string> = {};

  for (const [key, val] of Object.entries(stored.binaries)) {
    if (typeof val === 'string') {
      resolvedBinaries[key] = val;
    } else if (val instanceof Blob) {
      const objUrl = URL.createObjectURL(val);
      createdUrls.push(objUrl);
      resolvedBinaries[key] = objUrl;
    }
  }

  return {
    content: {
      id: stored.id,
      toc: stored.toc,
      blocks: stored.blocks,
      notes: stored.notes,
      binaries: resolvedBinaries,
    },
    revokeUrls: () => {
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    },
  };
}

export async function saveParsedBook(parsed: ParsedFb2Book): Promise<BookMeta> {
  const db = await getDb();

  const existing = await db.getAll('books-meta');
  const duplicate = existing.find(
    (b) =>
      b.title.toLowerCase() === parsed.meta.title.toLowerCase() &&
      b.author.toLowerCase() === parsed.meta.author.toLowerCase()
  );

  const now = Date.now();
  const id = duplicate ? duplicate.id : generateId();
  const firstChapter = parsed.content.toc[0]?.title;

  const wordCount =
    parsed.meta.wordCount ??
    parsed.content.blocks.reduce((acc, b) => {
      const words = b.plainText ? b.plainText.trim().split(/\s+/).filter(Boolean).length : 0;
      return acc + words;
    }, 0);

  const meta: BookMeta = {
    ...parsed.meta,
    wordCount,
    id,
    addedAt: duplicate ? duplicate.addedAt : now,
    lastOpenedAt: now,
    progress: duplicate ? duplicate.progress : 0,
    currentBlockIndex: duplicate ? duplicate.currentBlockIndex : 0,
    currentSectionId: duplicate ? duplicate.currentSectionId : parsed.content.toc[0]?.id,
    currentSectionTitle: duplicate ? duplicate.currentSectionTitle : firstChapter,
  };

  // Конвертируем бинарные иллюстрации в компактные Blob для экономии памяти на больших книгах
  const blobBinaries: Record<string, Blob | string> = {};
  for (const [k, v] of Object.entries(parsed.content.binaries)) {
    blobBinaries[k] = dataUrlToBlob(v);
  }

  const content: StoredBookContent = {
    ...parsed.content,
    binaries: blobBinaries,
    id,
  };

  const tx = db.transaction(['books-meta', 'books-content'], 'readwrite');
  await Promise.all([
    tx.objectStore('books-meta').put(meta),
    tx.objectStore('books-content').put(content),
    tx.done,
  ]);

  return meta;
}

export async function updateBookProgress(
  id: string,
  updates: {
    progress: number;
    currentBlockIndex: number;
    currentSectionId?: string;
    currentSectionTitle?: string;
    touchOpenedAt?: boolean;
  }
): Promise<void> {
  const db = await getDb();
  const existing = await db.get('books-meta', id);
  if (!existing) return;

  const updated: BookMeta = {
    ...existing,
    progress: Math.min(1, Math.max(0, updates.progress)),
    currentBlockIndex: Math.max(0, updates.currentBlockIndex),
    currentSectionId: updates.currentSectionId ?? existing.currentSectionId,
    currentSectionTitle: updates.currentSectionTitle ?? existing.currentSectionTitle,
    lastOpenedAt: updates.touchOpenedAt ? Date.now() : existing.lastOpenedAt,
  };

  await db.put('books-meta', updated);
}

export async function resetBookProgress(id: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('books-meta', id);
  if (!existing) return;
  await db.put('books-meta', {
    ...existing,
    progress: 0,
    currentBlockIndex: 0,
  });
}

export async function updateBookMetadata(
  id: string,
  patch: Partial<
    Pick<
      BookMeta,
      | 'title'
      | 'author'
      | 'sequenceName'
      | 'sequenceNumber'
      | 'annotation'
      | 'coverDataUrl'
      | 'shelves'
    >
  >
): Promise<BookMeta | undefined> {
  const db = await getDb();
  const existing = await db.get('books-meta', id);
  if (!existing) return undefined;
  const updated: BookMeta = {
    ...existing,
    ...patch,
  };
  await db.put('books-meta', updated);
  return updated;
}

export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  const [bookmarks, highlights] = await Promise.all([
    db.getAllFromIndex('bookmarks', 'by-bookId', id),
    db.getAllFromIndex('highlights', 'by-bookId', id),
  ]);
  const tx = db.transaction(
    ['books-meta', 'books-content', 'bookmarks', 'highlights'],
    'readwrite'
  );
  await tx.objectStore('books-meta').delete(id);
  await tx.objectStore('books-content').delete(id);
  for (const bm of bookmarks) {
    await tx.objectStore('bookmarks').delete(bm.id);
  }
  for (const hl of highlights) {
    await tx.objectStore('highlights').delete(hl.id);
  }
  await tx.done;
}

export async function getBookmarksForBook(bookId: string): Promise<BookmarkItem[]> {
  const db = await getDb();
  const items = await db.getAllFromIndex('bookmarks', 'by-bookId', bookId);
  return items.sort((a, b) => a.blockIndex - b.blockIndex);
}

export async function addBookmark(
  data: Omit<BookmarkItem, 'id' | 'createdAt'>
): Promise<BookmarkItem> {
  const db = await getDb();
  const item: BookmarkItem = {
    ...data,
    id: generateId(),
    createdAt: Date.now(),
  };
  await db.put('bookmarks', item);
  return item;
}

export async function removeBookmark(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('bookmarks', id);
}

export async function getHighlightsForBook(bookId: string): Promise<HighlightItem[]> {
  const db = await getDb();
  const items = await db.getAllFromIndex('highlights', 'by-bookId', bookId);
  return items.sort((a, b) => a.blockIndex - b.blockIndex || a.createdAt - b.createdAt);
}

export async function addHighlight(
  data: Omit<HighlightItem, 'id' | 'createdAt'>
): Promise<HighlightItem> {
  const db = await getDb();
  const item: HighlightItem = {
    ...data,
    id: generateId(),
    createdAt: Date.now(),
  };
  await db.put('highlights', item);
  return item;
}

export async function updateHighlightNote(id: string, note: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('highlights', id);
  if (!existing) return;
  await db.put('highlights', { ...existing, note: note.trim() || undefined });
}

export async function removeHighlight(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('highlights', id);
}

export async function exportLibraryBackup(): Promise<LibraryBackupPayload> {
  const db = await getDb();
  const [books, bookmarks, highlights] = await Promise.all([
    db.getAll('books-meta'),
    db.getAll('bookmarks'),
    db.getAll('highlights'),
  ]);

  const byId = new Map(books.map((b) => [b.id, b]));

  return {
    version: 1,
    exportedAt: Date.now(),
    booksProgress: books.map((b) => ({
      title: b.title,
      author: b.author,
      progress: b.progress,
      currentBlockIndex: b.currentBlockIndex,
      currentSectionId: b.currentSectionId,
      currentSectionTitle: b.currentSectionTitle,
      shelves: b.shelves,
    })),
    bookmarks: bookmarks
      .filter((bm) => byId.has(bm.bookId))
      .map((bm) => {
        const b = byId.get(bm.bookId)!;
        const { bookId: _unused, ...rest } = bm;
        return { ...rest, bookTitle: b.title, bookAuthor: b.author };
      }),
    highlights: highlights
      .filter((hl) => byId.has(hl.bookId))
      .map((hl) => {
        const b = byId.get(hl.bookId)!;
        const { bookId: _unused, ...rest } = hl;
        return { ...rest, bookTitle: b.title, bookAuthor: b.author };
      }),
  };
}

export async function importLibraryBackup(payload: LibraryBackupPayload): Promise<number> {
  const db = await getDb();
  const books = await db.getAll('books-meta');
  const findBook = (title: string, author: string) =>
    books.find(
      (b) =>
        b.title.toLowerCase() === title.toLowerCase() &&
        b.author.toLowerCase() === author.toLowerCase()
    );

  let matchedCount = 0;
  const tx = db.transaction(['books-meta', 'bookmarks', 'highlights'], 'readwrite');

  for (const bp of payload.booksProgress ?? []) {
    const target = findBook(bp.title, bp.author);
    if (target) {
      matchedCount += 1;
      await tx.objectStore('books-meta').put({
        ...target,
        progress: bp.progress,
        currentBlockIndex: bp.currentBlockIndex,
        currentSectionId: bp.currentSectionId ?? target.currentSectionId,
        currentSectionTitle: bp.currentSectionTitle ?? target.currentSectionTitle,
        shelves: bp.shelves ?? target.shelves,
      });
    }
  }

  for (const bm of payload.bookmarks ?? []) {
    const target = findBook(bm.bookTitle, bm.bookAuthor);
    if (target) {
      const { bookTitle: _t, bookAuthor: _a, ...rest } = bm;
      await tx.objectStore('bookmarks').put({
        ...rest,
        bookId: target.id,
      });
    }
  }

  for (const hl of payload.highlights ?? []) {
    const target = findBook(hl.bookTitle, hl.bookAuthor);
    if (target) {
      const { bookTitle: _t, bookAuthor: _a, ...rest } = hl;
      await tx.objectStore('highlights').put({
        ...rest,
        bookId: target.id,
      });
    }
  }

  await tx.done;
  return matchedCount;
}
