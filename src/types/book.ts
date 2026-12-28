export type ThemeId = 'warm-paper' | 'parchment' | 'cozy-evening' | 'dark-chocolate';

export type ReaderFont =
  | 'nunito'
  | 'rubik'
  | 'mulish'
  | 'ptsans'
  | 'inter'
  | 'vollkorn'
  | 'literata'
  | 'lora'
  | 'ptserif'
  | 'merriweather';

export type ReadingMode = 'scroll' | 'paged';

export type TextAlignMode = 'justify' | 'left';

export type BookshelfSort = 'recent' | 'title' | 'author';

export type LibraryFilter = 'all' | 'reading' | 'new' | 'finished';

export type LibraryViewMode = 'grid' | 'list';

export type BookFormat = 'fb2' | 'epub' | 'txt';

export type HighlightColor = 'amber' | 'sage' | 'terracotta';

export interface ReaderSettings {
  theme: ThemeId;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  columnWidth: number;
  textAlign: TextAlignMode;
  hyphens: boolean;
  dropCap: boolean;
  readingMode: ReadingMode;
  twoPageSpread: boolean;
  chapterPageBreak: boolean;
  paperPageMarkers: boolean;
  warmthLevel: number; // 0..60
  autoNightTheme: boolean;
  focusMode: boolean;
  libraryViewMode: LibraryViewMode;
}

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'emphasis'; children: InlineNode[] }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'strikethrough'; children: InlineNode[] }
  | { type: 'sub'; children: InlineNode[] }
  | { type: 'sup'; children: InlineNode[] }
  | { type: 'code'; text: string }
  | { type: 'note-ref'; noteId: string; label: string }
  | { type: 'link'; href: string; children: InlineNode[] }
  | { type: 'image'; imageId: string; alt?: string };

export interface EpigraphData {
  paragraphs: InlineNode[][];
  authors: InlineNode[][];
}

export interface PoemStanza {
  title?: InlineNode[][];
  verses: InlineNode[][];
}

export interface TableCellData {
  isHeader: boolean;
  content: InlineNode[];
  colSpan?: number;
  rowSpan?: number;
}

export type BookBlock =
  | {
      type: 'title';
      index: number;
      sectionId: string;
      anchorId?: string;
      level: number;
      lines: InlineNode[][];
      plainText: string;
    }
  | {
      type: 'subtitle';
      index: number;
      sectionId: string;
      anchorId?: string;
      content: InlineNode[];
      plainText: string;
    }
  | {
      type: 'paragraph';
      index: number;
      sectionId: string;
      anchorId?: string;
      content: InlineNode[];
      isFirstInSection?: boolean;
      allowDropCap?: boolean;
      plainText: string;
    }
  | {
      type: 'epigraph';
      index: number;
      sectionId: string;
      anchorId?: string;
      paragraphs: InlineNode[][];
      authors: InlineNode[][];
      plainText: string;
    }
  | {
      type: 'poem';
      index: number;
      sectionId: string;
      anchorId?: string;
      title?: InlineNode[][];
      epigraphs?: EpigraphData[];
      stanzas: PoemStanza[];
      authors: InlineNode[][];
      date?: string;
      plainText: string;
    }
  | {
      type: 'cite';
      index: number;
      sectionId: string;
      anchorId?: string;
      paragraphs: InlineNode[][];
      authors: InlineNode[][];
      plainText: string;
    }
  | {
      type: 'empty-line';
      index: number;
      sectionId: string;
      plainText: string;
    }
  | {
      type: 'image';
      index: number;
      sectionId: string;
      anchorId?: string;
      imageId: string;
      alt?: string;
      title?: string;
      plainText: string;
    }
  | {
      type: 'table';
      index: number;
      sectionId: string;
      anchorId?: string;
      rows: { cells: TableCellData[] }[];
      plainText: string;
    };

export interface FootnoteItem {
  id: string;
  title: string;
  paragraphs: InlineNode[][];
  plainText: string;
}

export interface TocItem {
  id: string;
  title: string;
  blockIndex: number;
  level: number;
  children: TocItem[];
}

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  format?: BookFormat;
  shelves?: string[];
  sequenceName?: string;
  sequenceNumber?: string;
  annotation?: string;
  lang: string;
  year?: string;
  coverDataUrl?: string;
  addedAt: number;
  lastOpenedAt: number;
  progress: number; // 0..1
  currentBlockIndex: number;
  currentSectionId?: string;
  currentSectionTitle?: string;
  totalBlocks: number;
  wordCount?: number;
  encoding: string;
}

export interface StoredBookContent {
  id: string;
  toc: TocItem[];
  blocks: BookBlock[];
  notes: Record<string, FootnoteItem>;
  binaries: Record<string, Blob | string>;
}

export interface BookContent {
  id: string;
  toc: TocItem[];
  blocks: BookBlock[];
  notes: Record<string, FootnoteItem>;
  binaries: Record<string, string>;
}

export interface ParsedFb2Book {
  meta: Omit<
    BookMeta,
    | 'id'
    | 'addedAt'
    | 'lastOpenedAt'
    | 'progress'
    | 'currentBlockIndex'
    | 'currentSectionId'
    | 'currentSectionTitle'
  >;
  content: Omit<BookContent, 'id'>;
}

export interface BookmarkItem {
  id: string;
  bookId: string;
  blockIndex: number;
  progress: number;
  sectionTitle: string;
  excerpt: string;
  createdAt: number;
}

export interface HighlightItem {
  id: string;
  bookId: string;
  blockIndex: number;
  sectionTitle: string;
  text: string;
  note?: string;
  color: HighlightColor;
  createdAt: number;
}

export interface LibraryBackupPayload {
  version: 1;
  exportedAt: number;
  booksProgress: {
    title: string;
    author: string;
    progress: number;
    currentBlockIndex: number;
    currentSectionId?: string;
    currentSectionTitle?: string;
    shelves?: string[];
  }[];
  bookmarks: (Omit<BookmarkItem, 'bookId'> & { bookTitle: string; bookAuthor: string })[];
  highlights: (Omit<HighlightItem, 'bookId'> & { bookTitle: string; bookAuthor: string })[];
}
