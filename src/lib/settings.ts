import { BookshelfSort, ReaderSettings, ThemeId } from '../types/book';

const SETTINGS_STORAGE_KEY = 'pereplet_reader_settings_v1';
const SORT_STORAGE_KEY = 'pereplet_bookshelf_sort_v1';

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: 'warm-paper',
  fontFamily: 'literata',
  fontSize: 19,
  lineHeight: 1.72,
  columnWidth: 680,
  textAlign: 'justify',
  hyphens: true,
  dropCap: true,
  readingMode: 'scroll',
  twoPageSpread: true,
  chapterPageBreak: true,
  paperPageMarkers: true,
  warmthLevel: 0,
  autoNightTheme: false,
  focusMode: false,
  libraryViewMode: 'grid',
};

export function resolveEffectiveTheme(settings: ReaderSettings): ThemeId {
  if (!settings.autoNightTheme) return settings.theme;
  const hour = new Date().getHours();
  const isNight = hour >= 21 || hour < 7;
  if (isNight) {
    return settings.theme === 'dark-chocolate' ? 'dark-chocolate' : 'cozy-evening';
  }
  return settings.theme === 'parchment' ? 'parchment' : 'warm-paper';
}

export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_READER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>;
    return {
      ...DEFAULT_READER_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Игнорируем переполнение или блокировку localStorage
  }
}

export function loadBookshelfSort(): BookshelfSort {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    if (raw === 'recent' || raw === 'title' || raw === 'author') {
      return raw;
    }
    return 'recent';
  } catch {
    return 'recent';
  }
}

export function saveBookshelfSort(sort: BookshelfSort): void {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, sort);
  } catch {
    // noop
  }
}
