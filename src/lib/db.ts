import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { BookContent, BookMeta, BookmarkItem, ParsedFb2Book } from '../types/book';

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
    value: BookContent;
  };
  bookmarks: {
    key: string;
    value: BookmarkItem;
    indexes: {
      'by-bookId': string;
    };
  };
}

const DB_NAME = 'pereplet-fb2-library';
const DB_VERSION = 1;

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

export async function getAllBooksMeta(): Promise<BookMeta[]> {
  const db = await getDb();
  return db.getAll('books-meta');
}

export async function getBookMeta(id: string): Promise<BookMeta | undefined> {
  const db = await getDb();
  return db.get('books-meta', id);
}

export async function getBookContent(id: string): Promise<BookContent | undefined> {
  const db = await getDb();
  return db.get('books-content', id);
}

export async function saveParsedBook(parsed: ParsedFb2Book): Promise<BookMeta> {
  const db = await getDb();

  // Проверяем, нет ли уже книги с тем же названием и автором
  const existing = await db.getAll('books-meta');
  const duplicate = existing.find(
    (b) =>
      b.title.toLowerCase() === parsed.meta.title.toLowerCase() &&
      b.author.toLowerCase() === parsed.meta.author.toLowerCase()
  );

  const now = Date.now();
  const id = duplicate ? duplicate.id : generateId();
  const firstChapter = parsed.content.toc[0]?.title;

  const meta: BookMeta = {
    ...parsed.meta,
    id,
    addedAt: duplicate ? duplicate.addedAt : now,
    lastOpenedAt: now,
    progress: duplicate ? duplicate.progress : 0,
    currentBlockIndex: duplicate ? duplicate.currentBlockIndex : 0,
    currentSectionId: duplicate ? duplicate.currentSectionId : parsed.content.toc[0]?.id,
    currentSectionTitle: duplicate ? duplicate.currentSectionTitle : firstChapter,
  };

  const content: BookContent = {
    ...parsed.content,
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

export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  const bookmarks = await db.getAllFromIndex('bookmarks', 'by-bookId', id);
  const tx = db.transaction(['books-meta', 'books-content', 'bookmarks'], 'readwrite');
  await tx.objectStore('books-meta').delete(id);
  await tx.objectStore('books-content').delete(id);
  for (const bm of bookmarks) {
    await tx.objectStore('bookmarks').delete(bm.id);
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
