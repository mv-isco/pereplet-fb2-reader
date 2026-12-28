import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  HelpCircle,
  Info,
  ListTree,
  ScrollText,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BookContent,
  BookMeta,
  BookmarkItem,
  FootnoteItem,
  HighlightColor,
  HighlightItem,
  ReaderSettings,
  ThemeId,
  TocItem,
} from '../types/book';
import { THEMES, getFontCssFamily } from '../lib/themes';
import { downloadQuoteCardPng } from '../lib/quoteCard';
import { recordReadingSeconds } from '../lib/readingStats';
import { stripSoftHyphens } from '../lib/ruHyphenator';
import { BookBlocksRenderer } from './BookBlocksRenderer';
import { BookDetailsModal, BookMetadataPatch } from './BookDetailsModal';
import { BookSearchModal } from './BookSearchModal';
import { FootnotePopover } from './FootnotePopover';
import { HotkeysModal } from './HotkeysModal';
import { ImageLightbox } from './ImageLightbox';
import { ReaderSettingsPopover } from './ReaderSettingsPopover';
import { DrawerTab, ReaderDrawer } from './ReaderDrawer';
import { SelectionToolbar } from './SelectionToolbar';
import { TtsPlayerBar } from './TtsPlayerBar';
import { WordLookupModal } from './WordLookupModal';

interface ReaderViewProps {
  meta: BookMeta;
  content: BookContent;
  allShelves: string[];
  settings: ReaderSettings;
  bookmarks: BookmarkItem[];
  highlights: HighlightItem[];
  onBackToShelf: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onUpdateBookMetadata: (bookId: string, patch: BookMetadataPatch) => Promise<void>;
  onSaveProgress: (data: {
    progress: number;
    currentBlockIndex: number;
    currentSectionId?: string;
    currentSectionTitle?: string;
  }) => void;
  onResetProgress: (bookId: string) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onAddBookmark: (data: {
    blockIndex: number;
    progress: number;
    sectionTitle: string;
    excerpt: string;
  }) => Promise<void>;
  onRemoveBookmark: (id: string) => Promise<void>;
  onAddHighlight: (data: {
    blockIndex: number;
    sectionTitle: string;
    text: string;
    note?: string;
    color: HighlightColor;
  }) => Promise<void>;
  onUpdateHighlightNote: (id: string, note: string) => Promise<void>;
  onRemoveHighlight: (id: string) => Promise<void>;
}

interface FlatSection {
  id: string;
  title: string;
  blockIndex: number;
  endBlockIndex: number;
}

function flattenTocWithBounds(items: TocItem[], totalBlocks: number): FlatSection[] {
  const raw: { id: string; title: string; blockIndex: number }[] = [];
  const walk = (list: TocItem[]) => {
    for (const item of list) {
      raw.push({ id: item.id, title: item.title, blockIndex: item.blockIndex });
      if (item.children.length > 0) walk(item.children);
    }
  };
  walk(items);

  return raw.map((sec, idx) => ({
    ...sec,
    endBlockIndex: idx < raw.length - 1 ? raw[idx + 1].blockIndex - 1 : totalBlocks - 1,
  }));
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  meta,
  content,
  allShelves,
  settings,
  bookmarks,
  highlights,
  onBackToShelf,
  onUpdateSettings,
  onUpdateBookMetadata,
  onSaveProgress,
  onResetProgress,
  onDeleteBook,
  onAddBookmark,
  onRemoveBookmark,
  onAddHighlight,
  onUpdateHighlightNote,
  onRemoveHighlight,
}) => {
  const [chromeVisible, setChromeVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('toc');
  const [searchOpen, setSearchOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [hotkeysOpen, setHotkeysOpen] = useState(false);
  const [ttsOpen, setTtsOpen] = useState(false);
  const [ttsBlockIndex, setTtsBlockIndex] = useState<number | null>(null);
  const [lookupTerm, setLookupTerm] = useState<string | null>(null);
  const [pageJumpOpen, setPageJumpOpen] = useState(false);
  const [pageJumpInput, setPageJumpInput] = useState('');

  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption?: string;
  } | null>(null);
  const [activeFootnote, setActiveFootnote] = useState<{
    footnote: FootnoteItem;
    anchorRect: DOMRect;
  } | null>(null);

  const [selectionState, setSelectionState] = useState<{
    text: string;
    blockIndex: number;
    rect: DOMRect;
  } | null>(null);
  const [pulsedBlockIndex, setPulsedBlockIndex] = useState<number | null>(null);

  const [currentBlockIndex, setCurrentBlockIndex] = useState<number>(
    meta.currentBlockIndex || 0
  );
  const [progress, setProgress] = useState<number>(meta.progress || 0);

  const stageRef = useRef<HTMLDivElement>(null);
  const pagedViewportRef = useRef<HTMLDivElement>(null);
  const pagedFlowRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const touchSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const swipedJustNowRef = useRef(false);
  const wheelAccumRef = useRef(0);
  const wheelLockUntilRef = useRef(0);
  const lastActivityRef = useRef(Date.now());

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const [currentPage, setCurrentPage] = useState(0); // индекс разворота (0..totalPages-1)
  const [totalPages, setTotalPages] = useState(1); // количество экранов/разворотов
  const [totalSingleSheets, setTotalSingleSheets] = useState(1); // реальное количество отдельных страниц

  const currentBlockRef = useRef(currentBlockIndex);
  currentBlockRef.current = currentBlockIndex;
  const restoredInitialRef = useRef(false);

  // Тихий учёт времени чтения для «Дневника чтения»
  const markActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        Date.now() - lastActivityRef.current < 150_000
      ) {
        recordReadingSeconds(15);
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  const flatSections = useMemo(
    () => flattenTocWithBounds(content.toc, content.blocks.length),
    [content.toc, content.blocks.length]
  );

  // Кумулятивное число слов и условная бумажная разметка страниц (1500 знаков = 1 бум. стр.)
  const { cumulativeWords, paperPageData } = useMemo(() => {
    const wordsArr = new Array<number>(content.blocks.length + 1);
    wordsArr[0] = 0;

    const markerMap = new Map<number, number>();
    const pageStartBlocks: number[] = [0];
    const blockToPaperPage = new Array<number>(Math.max(1, content.blocks.length)).fill(1);

    let charAccum = 0;
    let currentPaper = 1;

    for (let i = 0; i < content.blocks.length; i++) {
      const txt = content.blocks[i].plainText || '';
      const w = txt ? txt.trim().split(/\s+/).filter(Boolean).length : 0;
      wordsArr[i + 1] = wordsArr[i] + w;

      const nextPaper = Math.floor(charAccum / 1500) + 1;
      if (nextPaper > currentPaper && content.blocks[i].type === 'paragraph') {
        currentPaper = nextPaper;
        markerMap.set(i, currentPaper);
        while (pageStartBlocks.length < currentPaper) {
          pageStartBlocks.push(i);
        }
      }
      blockToPaperPage[i] = currentPaper;
      charAccum += txt.length;
    }

    return {
      cumulativeWords: wordsArr,
      paperPageData: {
        markerMap,
        pageStartBlocks,
        blockToPaperPage,
        totalPaperPages: Math.max(1, currentPaper),
      },
    };
  }, [content.blocks]);

  const activeSection = useMemo(() => {
    let found: FlatSection | undefined = flatSections[0];
    for (const sec of flatSections) {
      if (sec.blockIndex <= currentBlockIndex) {
        found = sec;
      } else {
        break;
      }
    }
    return found;
  }, [flatSections, currentBlockIndex]);

  const chapterMinutesLeft = useMemo(() => {
    if (!activeSection || content.blocks.length === 0) return 1;
    const startIdx = Math.min(content.blocks.length, Math.max(0, currentBlockIndex));
    const endIdx = Math.min(
      content.blocks.length,
      Math.max(startIdx, activeSection.endBlockIndex + 1)
    );
    const wordsLeft = Math.max(0, cumulativeWords[endIdx] - cumulativeWords[startIdx]);
    return Math.max(1, Math.ceil(wordsLeft / 205));
  }, [activeSection, content.blocks.length, currentBlockIndex, cumulativeWords]);

  const highlightsByBlock = useMemo(() => {
    const map = new Map<number, HighlightItem[]>();
    for (const hl of highlights) {
      const existing = map.get(hl.blockIndex);
      if (existing) existing.push(hl);
      else map.set(hl.blockIndex, [hl]);
    }
    return map;
  }, [highlights]);

  const fontCss = useMemo(
    () => getFontCssFamily(settings.fontFamily),
    [settings.fontFamily]
  );

  // Геометрия книжного листа и разворота в режиме «Страницы»
  const pagedMetrics = useMemo(() => {
    const isMobile = stageSize.width < 768;
    const outerPadX = isMobile ? 20 : 108;
    const outerPadY = stageSize.height >= 720 ? 132 : 104;
    const sheetInnerPadX = isMobile ? 16 : 36;
    const sheetChromeY = 68; // место под верхний колонтитул и нижнюю колонцифру внутри листа

    const availW = Math.max(240, Math.floor(stageSize.width - outerPadX - sheetInnerPadX * 2));
    const availH = Math.max(220, Math.floor(stageSize.height - outerPadY - sheetChromeY));

    const isSpread = !isMobile && settings.twoPageSpread && availW >= 880;
    if (isSpread) {
      const gap = 60;
      const desiredTotal = Math.min(availW, settings.columnWidth * 2 + gap);
      const colWidth = Math.max(280, Math.floor((desiredTotal - gap) / 2));
      const viewportWidth = colWidth * 2 + gap;
      const colUnit = colWidth + gap;
      const stride = colUnit * 2;
      return {
        isSpread: true,
        colsPerView: 2,
        colWidth,
        gap,
        viewportWidth,
        viewportHeight: availH,
        sheetPadX: sheetInnerPadX,
        colUnit,
        stride,
      };
    } else {
      const gap = 48;
      const colWidth = Math.max(230, Math.floor(Math.min(availW, settings.columnWidth)));
      const colUnit = colWidth + gap;
      return {
        isSpread: false,
        colsPerView: 1,
        colWidth,
        gap,
        viewportWidth: colWidth,
        viewportHeight: availH,
        sheetPadX: sheetInnerPadX,
        colUnit,
        stride: colUnit,
      };
    }
  }, [stageSize, settings.twoPageSpread, settings.columnWidth]);

  useLayoutEffect(() => {
    const updateSize = () => {
      if (stageRef.current) {
        setStageSize({
          width: stageRef.current.clientWidth,
          height: stageRef.current.clientHeight,
        });
      } else {
        setStageSize({ width: window.innerWidth, height: window.innerHeight });
      }
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    if (stageRef.current) observer.observe(stageRef.current);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  const getPageForBlock = useCallback(
    (blockIdx: number, pagesCount: number): number => {
      const flow = pagedFlowRef.current;
      if (!flow) return 0;
      const targetEl = flow.querySelector<HTMLElement>(
        `[data-block-index="${blockIdx}"]`
      );
      if (!targetEl) return 0;

      const flowRect = flow.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const relLeft = Math.max(0, targetRect.left - flowRect.left);
      const colIndex = Math.floor((relLeft + 8) / pagedMetrics.colUnit);
      const pageIdx = Math.floor(colIndex / pagedMetrics.colsPerView);
      return Math.max(0, Math.min(pagesCount - 1, pageIdx));
    },
    [pagedMetrics.colUnit, pagedMetrics.colsPerView]
  );

  const recalculatePages = useCallback(
    (preserveBlockIndex?: number) => {
      if (settings.readingMode !== 'paged') return;
      const flow = pagedFlowRef.current;
      if (!flow) return;

      const rawCols = Math.max(
        1,
        Math.round((flow.scrollWidth + pagedMetrics.gap) / pagedMetrics.colUnit)
      );
      const computedSpreads = Math.max(1, Math.ceil(rawCols / pagedMetrics.colsPerView));
      setTotalSingleSheets(rawCols);
      setTotalPages(computedSpreads);

      const anchorBlock =
        typeof preserveBlockIndex === 'number'
          ? preserveBlockIndex
          : currentBlockRef.current;
      const nextPage =
        anchorBlock <= 0 ? 0 : getPageForBlock(anchorBlock, computedSpreads);

      setCurrentPage(nextPage);
      const nextProgress =
        computedSpreads <= 1 ? 1 : nextPage / Math.max(1, computedSpreads - 1);
      setProgress(nextProgress);
    },
    [
      settings.readingMode,
      pagedMetrics.gap,
      pagedMetrics.colUnit,
      pagedMetrics.colsPerView,
      getPageForBlock,
    ]
  );

  useLayoutEffect(() => {
    if (settings.readingMode !== 'paged') return;
    const anchor = currentBlockRef.current;
    const raf = requestAnimationFrame(() => recalculatePages(anchor));
    const timer = window.setTimeout(() => recalculatePages(anchor), 180);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [
    settings.readingMode,
    settings.fontFamily,
    settings.fontSize,
    settings.lineHeight,
    settings.columnWidth,
    settings.textAlign,
    settings.hyphens,
    settings.dropCap,
    settings.twoPageSpread,
    settings.chapterPageBreak,
    pagedMetrics.viewportWidth,
    pagedMetrics.viewportHeight,
    recalculatePages,
  ]);

  useLayoutEffect(() => {
    if (settings.readingMode !== 'scroll') return;
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    const targetBlock = currentBlockRef.current;
    const raf = requestAnimationFrame(() => {
      if (targetBlock > 0) {
        const el = scroller.querySelector<HTMLElement>(
          `[data-block-index="${targetBlock}"]`
        );
        if (el) {
          el.scrollIntoView({ block: 'start' });
          scroller.scrollTop = Math.max(0, scroller.scrollTop - 84);
        }
      } else if (!restoredInitialRef.current && meta.progress > 0) {
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        scroller.scrollTop = meta.progress * maxScroll;
      }
      restoredInitialRef.current = true;
    });

    return () => cancelAnimationFrame(raf);
  }, [settings.readingMode, meta.id]);

  const syncVisibleBlockOnPage = useCallback((pageIdx: number, pagesCount: number) => {
    const viewport = pagedViewportRef.current;
    const flow = pagedFlowRef.current;
    if (!viewport || !flow) return;

    if (pageIdx <= 0) {
      setCurrentBlockIndex(0);
      setProgress(0);
      return;
    }

    const vpRect = viewport.getBoundingClientRect();
    const nodes = flow.querySelectorAll<HTMLElement>('[data-block-index]');
    let firstVisibleIdx: number | null = null;
    let prominentHeadingIdx: number | null = null;

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        r.height > 0 &&
        r.right > vpRect.left + 12 &&
        r.left < vpRect.right - 12 &&
        r.bottom > vpRect.top + 12 &&
        r.top < vpRect.bottom - 12
      ) {
        const idx = Number(el.getAttribute('data-block-index'));
        if (!Number.isNaN(idx)) {
          if (firstVisibleIdx === null) firstVisibleIdx = idx;
          if (el.tagName === 'HEADER') prominentHeadingIdx = idx;
        }
      }
    }

    const foundIdx =
      prominentHeadingIdx ?? firstVisibleIdx ?? currentBlockRef.current;
    const nextProgress = pagesCount <= 1 ? 1 : pageIdx / Math.max(1, pagesCount - 1);
    setCurrentBlockIndex(foundIdx);
    setProgress(nextProgress);
  }, []);

  const anyModalOpen =
    settingsOpen ||
    drawerOpen ||
    searchOpen ||
    detailsOpen ||
    hotkeysOpen ||
    pageJumpOpen ||
    Boolean(lookupTerm) ||
    Boolean(lightboxImage) ||
    Boolean(activeFootnote);

  const goToPage = useCallback(
    (targetPage: number, hideChrome = false) => {
      markActivity();
      const clamped = Math.max(0, Math.min(totalPages - 1, targetPage));
      setCurrentPage(clamped);
      setActiveFootnote(null);
      setSelectionState(null);
      if (hideChrome && !anyModalOpen) {
        setChromeVisible(false);
      }
      window.setTimeout(() => {
        syncVisibleBlockOnPage(clamped, totalPages);
      }, 290);
    },
    [totalPages, anyModalOpen, syncVisibleBlockOnPage, markActivity]
  );

  // Плавное перелистывание колёсиком мыши и трекпадом в режиме «Страницы»
  const handleWheelInPaged = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (settings.readingMode !== 'paged' || anyModalOpen) return;
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;

      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      wheelAccumRef.current += delta;

      if (Math.abs(wheelAccumRef.current) >= 34) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        wheelLockUntilRef.current = now + 300;
        goToPage(currentPage + dir, true);
      }
    },
    [settings.readingMode, anyModalOpen, currentPage, goToPage]
  );

  const jumpToBlock = useCallback(
    (blockIdx: number, pulse = false) => {
      markActivity();
      const clamped = Math.max(0, Math.min(content.blocks.length - 1, blockIdx));
      setCurrentBlockIndex(clamped);
      setActiveFootnote(null);
      setSelectionState(null);

      if (pulse) {
        setPulsedBlockIndex(clamped);
        window.setTimeout(() => setPulsedBlockIndex(null), 2000);
      }

      if (settings.readingMode === 'scroll') {
        const scroller = scrollContainerRef.current;
        if (!scroller) return;
        const el = scroller.querySelector<HTMLElement>(
          `[data-block-index="${clamped}"]`
        );
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else {
        const targetPage = getPageForBlock(clamped, totalPages);
        setCurrentPage(targetPage);
        const nextProgress =
          totalPages <= 1 ? 1 : targetPage / Math.max(1, totalPages - 1);
        setProgress(nextProgress);
      }
    },
    [content.blocks.length, settings.readingMode, getPageForBlock, totalPages, markActivity]
  );

  // Синхронизация страницы/скролла при озвучке книги (TTS)
  const handleTtsActiveBlock = useCallback(
    (blockIdx: number) => {
      setTtsBlockIndex(blockIdx);
      setCurrentBlockIndex(blockIdx);
      if (settings.readingMode === 'paged') {
        const targetPage = getPageForBlock(blockIdx, totalPages);
        if (targetPage !== currentPage) {
          setCurrentPage(targetPage);
          const nextProgress =
            totalPages <= 1 ? 1 : targetPage / Math.max(1, totalPages - 1);
          setProgress(nextProgress);
        }
      } else {
        const scroller = scrollContainerRef.current;
        const el = scroller?.querySelector<HTMLElement>(`[data-block-index="${blockIdx}"]`);
        if (el && scroller) {
          const r = el.getBoundingClientRect();
          if (r.top < 72 || r.bottom > window.innerHeight - 110) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    },
    [settings.readingMode, getPageForBlock, totalPages, currentPage]
  );

  const handleInternalLinkClick = useCallback(
    (targetId: string) => {
      if (content.notes[targetId]) return;
      const blockByAnchor = content.blocks.find(
        (b) => ('anchorId' in b && b.anchorId === targetId) || b.sectionId === targetId
      );
      if (blockByAnchor) {
        jumpToBlock(blockByAnchor.index, true);
      }
    },
    [content.notes, content.blocks, jumpToBlock]
  );

  // Скролл с бинарным поиском O(log N)
  const lastScrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    if (settings.readingMode !== 'scroll') return;
    markActivity();
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    const st = scroller.scrollTop;
    const delta = st - lastScrollTopRef.current;
    lastScrollTopRef.current = st;

    if (activeFootnote) setActiveFootnote(null);
    if (selectionState) setSelectionState(null);

    if (delta > 14 && st > 90 && !anyModalOpen) {
      setChromeVisible(false);
    }

    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const isAtVeryBottom =
        scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight) <= 20;
      const ratio = isAtVeryBottom
        ? 1
        : Math.min(1, Math.max(0, scroller.scrollTop / maxScroll));
      setProgress(ratio);

      if (scroller.scrollTop <= 20) {
        setCurrentBlockIndex(0);
        return;
      }
      if (isAtVeryBottom && content.blocks.length > 0) {
        setCurrentBlockIndex(content.blocks.length - 1);
        return;
      }

      const nodes = scroller.querySelectorAll<HTMLElement>('[data-block-index]');
      if (nodes.length === 0) return;

      const thresholdY = Math.min(280, window.innerHeight * 0.35);
      let low = 0;
      let high = nodes.length - 1;
      let foundNodeIndex = 0;

      while (low <= high) {
        const mid = (low + high) >>> 1;
        const rect = nodes[mid].getBoundingClientRect();
        if (rect.bottom >= thresholdY) {
          foundNodeIndex = mid;
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }

      const parsed = Number(nodes[foundNodeIndex].getAttribute('data-block-index'));
      if (!Number.isNaN(parsed)) {
        setCurrentBlockIndex(parsed);
      }
    });
  }, [
    settings.readingMode,
    activeFootnote,
    selectionState,
    anyModalOpen,
    content.blocks.length,
    markActivity,
  ]);

  // Автосохранение прогресса
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onSaveProgress({
        progress,
        currentBlockIndex,
        currentSectionId: activeSection?.id,
        currentSectionTitle: activeSection?.title,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [progress, currentBlockIndex, activeSection, onSaveProgress]);

  const nearbyBookmark = useMemo(
    () => bookmarks.find((b) => Math.abs(b.blockIndex - currentBlockIndex) <= 2),
    [bookmarks, currentBlockIndex]
  );

  const buildCurrentExcerpt = useCallback((): string => {
    for (let i = currentBlockIndex; i < content.blocks.length; i++) {
      const text = stripSoftHyphens(content.blocks[i].plainText).trim();
      if (text.length > 0) {
        return text.length > 150 ? `${text.slice(0, 147).trimEnd()}…` : text;
      }
    }
    return meta.title;
  }, [content.blocks, currentBlockIndex, meta.title]);

  const handleCreateBookmarkHere = useCallback(async () => {
    await onAddBookmark({
      blockIndex: currentBlockIndex,
      progress,
      sectionTitle: activeSection?.title || meta.title,
      excerpt: buildCurrentExcerpt(),
    });
  }, [onAddBookmark, currentBlockIndex, progress, activeSection, meta.title, buildCurrentExcerpt]);

  const handleToggleBookmarkHere = useCallback(async () => {
    if (nearbyBookmark) {
      await onRemoveBookmark(nearbyBookmark.id);
    } else {
      await handleCreateBookmarkHere();
    }
  }, [nearbyBookmark, onRemoveBookmark, handleCreateBookmarkHere]);

  // Горячие клавиши и клавиатурная навигация
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      markActivity();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSettingsOpen(false);
        setDrawerOpen(false);
        setSearchOpen(true);
        return;
      }

      if (anyModalOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setHotkeysOpen(true);
        return;
      }
      if (e.key.toLowerCase() === 't' || e.key.toLowerCase() === 'е') {
        e.preventDefault();
        setDrawerTab('toc');
        setDrawerOpen(true);
        return;
      }
      if (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'и') {
        e.preventDefault();
        void handleToggleBookmarkHere();
        return;
      }
      if (
        (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'а') &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen().catch(() => {});
        }
        return;
      }

      if (settings.readingMode === 'paged') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          goToPage(currentPage + 1, true);
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          goToPage(currentPage - 1, true);
        } else if (e.key === ' ') {
          e.preventDefault();
          goToPage(e.shiftKey ? currentPage - 1 : currentPage + 1, true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          goToPage(0, false);
        } else if (e.key === 'End') {
          e.preventDefault();
          goToPage(totalPages - 1, false);
        }
      } else {
        const scroller = scrollContainerRef.current;
        if (!scroller) return;
        const pageStep = Math.max(240, scroller.clientHeight * 0.85);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          scroller.scrollBy({ top: 96, behavior: 'smooth' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          scroller.scrollBy({ top: -96, behavior: 'smooth' });
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          scroller.scrollBy({ top: pageStep, behavior: 'smooth' });
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          scroller.scrollBy({ top: -pageStep, behavior: 'smooth' });
        } else if (e.key === ' ') {
          e.preventDefault();
          scroller.scrollBy({
            top: e.shiftKey ? -pageStep : pageStep,
            behavior: 'smooth',
          });
        } else if (e.key === 'Home') {
          e.preventDefault();
          scroller.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (e.key === 'End') {
          e.preventDefault();
          scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    anyModalOpen,
    settings.readingMode,
    currentPage,
    totalPages,
    goToPage,
    handleToggleBookmarkHere,
    markActivity,
  ]);

  const checkTextSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const clean = stripSoftHyphens(sel.toString()).replace(/\s+/g, ' ').trim();
    if (clean.length < 2) return;

    const range = sel.getRangeAt(0);
    const anchorNode = range.startContainer;
    const el =
      anchorNode.nodeType === 1
        ? (anchorNode as HTMLElement)
        : anchorNode.parentElement;
    if (!el || !el.closest('.book-prose')) return;

    const blockEl = el.closest<HTMLElement>('[data-block-index]');
    const blockIdx = blockEl
      ? Number(blockEl.getAttribute('data-block-index'))
      : currentBlockRef.current;

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    setSelectionState({
      text: clean,
      blockIndex: Number.isNaN(blockIdx) ? currentBlockRef.current : blockIdx,
      rect,
    });
  }, []);

  const handleCopyEvent = useCallback((e: React.ClipboardEvent) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const cleaned = stripSoftHyphens(sel.toString());
    if (cleaned !== sel.toString()) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', cleaned);
    }
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      markActivity();
      if (e.touches.length !== 1) return;
      touchSwipeRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        time: Date.now(),
      };
    },
    [markActivity]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      window.setTimeout(checkTextSelection, 60);

      if (settings.readingMode !== 'paged' || !touchSwipeRef.current) return;
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) {
        touchSwipeRef.current = null;
        return;
      }

      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchSwipeRef.current.x;
      const dy = touch.clientY - touchSwipeRef.current.y;
      const dt = Date.now() - touchSwipeRef.current.time;
      touchSwipeRef.current = null;

      if (dt < 750 && Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        swipedJustNowRef.current = true;
        window.setTimeout(() => {
          swipedJustNowRef.current = false;
        }, 320);

        if (dx < 0) goToPage(currentPage + 1, true);
        else goToPage(currentPage - 1, true);
      }
    },
    [settings.readingMode, currentPage, goToPage, checkTextSelection]
  );

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (e.clientY <= 68 || e.clientY >= window.innerHeight - 76) {
      setChromeVisible(true);
    }
  }, []);

  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      markActivity();
      if (swipedJustNowRef.current) return;

      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) {
        checkTextSelection();
        return;
      }

      if (selectionState) {
        setSelectionState(null);
        return;
      }
      if (pageJumpOpen) {
        setPageJumpOpen(false);
        return;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (activeFootnote) {
        setActiveFootnote(null);
        return;
      }

      const vw = window.innerWidth;
      const ratioX = e.clientX / Math.max(1, vw);

      if (settings.readingMode === 'paged') {
        if (ratioX < 0.2) {
          goToPage(currentPage - 1, true);
          return;
        }
        if (ratioX > 0.8) {
          goToPage(currentPage + 1, true);
          return;
        }
      }

      setChromeVisible((prev) => !prev);
    },
    [
      selectionState,
      pageJumpOpen,
      settingsOpen,
      activeFootnote,
      settings.readingMode,
      currentPage,
      goToPage,
      checkTextSelection,
      markActivity,
    ]
  );

  const handleOpenFootnote = useCallback(
    (noteId: string, anchorEl: HTMLElement) => {
      const note = content.notes[noteId];
      if (!note) return;
      setActiveFootnote({
        footnote: note,
        anchorRect: anchorEl.getBoundingClientRect(),
      });
    },
    [content.notes]
  );

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (settings.readingMode === 'paged') {
      goToPage(Math.round(val), false);
    } else {
      const scroller = scrollContainerRef.current;
      if (!scroller) return;
      const ratio = val / 1000;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = ratio * maxScroll;
      setProgress(ratio);
    }
  };

  // Реальные номера открытых листов
  const leftSheetNum = pagedMetrics.isSpread ? currentPage * 2 + 1 : currentPage + 1;
  const rightSheetNum =
    pagedMetrics.isSpread && currentPage * 2 + 2 <= totalSingleSheets
      ? currentPage * 2 + 2
      : null;

  const currentVirtualPaperPage =
    paperPageData.blockToPaperPage[
      Math.min(paperPageData.blockToPaperPage.length - 1, Math.max(0, currentBlockIndex))
    ] || 1;

  const maxJumpPage =
    settings.readingMode === 'paged' ? totalSingleSheets : paperPageData.totalPaperPages;

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetNum = Math.max(1, Math.min(maxJumpPage, Number(pageJumpInput) || 1));
    setPageJumpOpen(false);
    if (settings.readingMode === 'paged') {
      const targetSpread = pagedMetrics.isSpread
        ? Math.floor((targetNum - 1) / 2)
        : targetNum - 1;
      goToPage(targetSpread, false);
    } else {
      const targetBlock = paperPageData.pageStartBlocks[targetNum - 1] ?? 0;
      jumpToBlock(targetBlock, true);
    }
  };

  const showBars = chromeVisible || anyModalOpen || ttsOpen;
  const percentText = `${Math.round(progress * 100)}%`;

  const pageLabelText =
    settings.readingMode === 'paged'
      ? rightSheetNum
        ? `Стр. ${leftSheetNum}–${rightSheetNum} из ${totalSingleSheets}`
        : `Стр. ${leftSheetNum} из ${totalSingleSheets}`
      : `Стр. ${currentVirtualPaperPage} из ${paperPageData.totalPaperPages}`;

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseUp={checkTextSelection}
      onCopy={handleCopyEvent}
      onWheel={handleWheelInPaged}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative h-screen w-screen overflow-hidden bg-paper-bg text-paper-text transition-colors duration-300"
    >
      {/* Тёплый вечерний янтарный светофильтр */}
      {settings.warmthLevel > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[88] transition-opacity duration-300"
          style={{
            backgroundColor: `rgba(224, 134, 40, ${(settings.warmthLevel * 0.0042).toFixed(3)})`,
            mixBlendMode: 'multiply',
          }}
        />
      )}

      {/* Верхняя панель */}
      <header
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 top-0 z-40 border-b border-paper-border bg-paper-bg/92 backdrop-blur-md transition-all duration-300 ${
          showBars
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-2.5 sm:px-6">
          <button
            type="button"
            onClick={onBackToShelf}
            aria-label="Вернуться на книжную полку"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-2 rounded-xl px-2.5 text-sm font-medium text-paper-text transition-colors hover:bg-paper-panel"
          >
            <ArrowLeft className="h-4 w-4 text-paper-accent" />
            <span className="hidden sm:inline">На полку</span>
          </button>

          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            title="Об издании, аннотация и полки"
            className="min-w-0 flex-1 rounded-xl px-2 py-1 text-center transition-colors hover:bg-paper-panel/70"
          >
            <span className="block truncate font-literata text-sm font-semibold text-paper-text sm:text-base">
              {meta.title}
            </span>
            <span className="block truncate text-[11px] text-paper-muted">
              {meta.author}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {/* Быстрое переключение «Свиток ↔ Страницы» в 1 клик прямо в шапке */}
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  readingMode: settings.readingMode === 'paged' ? 'scroll' : 'paged',
                })
              }
              title={
                settings.readingMode === 'paged'
                  ? 'Режим: Страницы (нажмите для свитка)'
                  : 'Режим: Свиток (нажмите для страниц)'
              }
              aria-label={
                settings.readingMode === 'paged'
                  ? 'Переключить на свиток'
                  : 'Переключить на страницы'
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-paper-border bg-paper-panel/80 px-2.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
            >
              {settings.readingMode === 'paged' ? (
                <>
                  <BookOpen className="h-3.5 w-3.5 text-paper-accent" />
                  <span className="hidden lg:inline">Страницы</span>
                </>
              ) : (
                <>
                  <ScrollText className="h-3.5 w-3.5 text-paper-accent" />
                  <span className="hidden lg:inline">Свиток</span>
                </>
              )}
            </button>

            {/* Быстрый переключатель тем на широком экране */}
            <div
              className="mx-0.5 hidden items-center gap-0.5 rounded-full bg-paper-panel p-1 xl:flex"
              role="radiogroup"
              aria-label="Быстрый выбор темы"
            >
              {THEMES.map((t) => {
                const active = t.id === settings.theme && !settings.autoNightTheme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`Тема: ${t.name}`}
                    title={t.name}
                    onClick={() =>
                      onUpdateSettings({ theme: t.id as ThemeId, autoNightTheme: false })
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                  >
                    <span
                      className={`block h-4 w-4 rounded-full transition-transform ${
                        active ? 'scale-110 ring-2 ring-paper-accent' : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor: t.bg,
                        boxShadow: 'inset 0 0 0 1px rgba(120, 100, 80, 0.3)',
                      }}
                    />
                  </button>
                );
              })}
            </div>

            {/* Озвучка книги вслух (TTS) */}
            <button
              type="button"
              aria-pressed={ttsOpen}
              onClick={() => {
                if (ttsOpen) {
                  setTtsOpen(false);
                  setTtsBlockIndex(null);
                } else {
                  setTtsOpen(true);
                }
              }}
              title="Слушать книгу вслух (офлайн-озвучка)"
              aria-label="Слушать книгу вслух"
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                ttsOpen
                  ? 'bg-paper-accentSoft text-paper-accent'
                  : 'text-paper-text hover:bg-paper-panel'
              }`}
            >
              <Headphones className="h-4 w-4" />
            </button>

            {/* Поиск по тексту книги */}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setSearchOpen(true);
              }}
              title="Поиск по книге (Ctrl+F)"
              aria-label="Поиск по тексту книги"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-text transition-colors hover:bg-paper-panel"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Закладка */}
            <button
              type="button"
              aria-pressed={Boolean(nearbyBookmark)}
              onClick={handleToggleBookmarkHere}
              title={
                nearbyBookmark
                  ? 'Убрать закладку (B)'
                  : 'Заложить текущее место (B)'
              }
              aria-label="Закладка на текущей странице"
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                nearbyBookmark
                  ? 'bg-paper-accentSoft text-paper-accent'
                  : 'text-paper-text hover:bg-paper-panel'
              }`}
            >
              <Bookmark
                className="h-4 w-4"
                fill={nearbyBookmark ? 'currentColor' : 'none'}
              />
            </button>

            {/* Содержание и конспект */}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setDrawerTab('toc');
                setDrawerOpen(true);
              }}
              title="Содержание, закладки и цитаты (T)"
              aria-label="Оглавление и конспект"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-text transition-colors hover:bg-paper-panel"
            >
              <ListTree className="h-4 w-4" />
            </button>

            {/* Настройки чтения */}
            <button
              type="button"
              data-settings-trigger="true"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
              title="Настройки чтения"
              aria-label="Настройки чтения"
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                settingsOpen
                  ? 'bg-paper-accentSoft text-paper-accent'
                  : 'text-paper-text hover:bg-paper-panel'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden md:inline">Настройки</span>
            </button>

            {/* Справка по клавишам */}
            <button
              type="button"
              onClick={() => setHotkeysOpen(true)}
              title="Горячие клавиши (?)"
              aria-label="Горячие клавиши"
              className="hidden h-10 w-10 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-panel hover:text-paper-text md:flex"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Поле чтения */}
      {settings.readingMode === 'scroll' ? (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onClick={handleStageClick}
          className="h-full w-full overflow-y-auto overflow-x-hidden px-5 pt-20 pb-28 sm:px-10 sm:pt-24 sm:pb-32"
        >
          <article
            lang={meta.lang || 'ru'}
            className={`book-prose book-scroll-flow mx-auto transition-[max-width] duration-200 ${
              settings.hyphens ? 'book-prose--hyphens' : 'book-prose--no-hyphens'
            } ${settings.focusMode ? 'book-focus-mode' : ''}`}
            style={{
              maxWidth: `${settings.columnWidth}px`,
              fontFamily: fontCss,
              fontSize: `${settings.fontSize}px`,
              lineHeight: settings.lineHeight,
              textAlign: settings.textAlign,
            }}
          >
            <BookBlocksRenderer
              blocks={content.blocks}
              binaries={content.binaries}
              dropCap={settings.dropCap}
              hyphens={settings.hyphens}
              paperPageMap={settings.paperPageMarkers ? paperPageData.markerMap : undefined}
              focusedBlockIndex={settings.focusMode ? currentBlockIndex : null}
              ttsBlockIndex={ttsOpen ? ttsBlockIndex : null}
              highlightsByBlock={highlightsByBlock}
              pulsedBlockIndex={pulsedBlockIndex}
              onOpenFootnote={handleOpenFootnote}
              onInternalLinkClick={handleInternalLinkClick}
              onOpenImage={(src, caption) => setLightboxImage({ src, caption })}
              onOpenNotesDrawer={() => {
                setDrawerTab('highlights');
                setDrawerOpen(true);
              }}
            />
          </article>
        </div>
      ) : (
        /* Настоящий книжный разворот в режиме «Страницы» */
        <div
          onClick={handleStageClick}
          className="relative flex h-full w-full items-center justify-center select-text"
        >
          <button
            type="button"
            disabled={currentPage <= 0}
            onClick={(e) => {
              e.stopPropagation();
              goToPage(currentPage - 1, false);
            }}
            aria-label="Предыдущая страница"
            className={`fixed left-2.5 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/85 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 md:flex ${
              showBars ? 'opacity-70' : 'opacity-0 hover:opacity-85'
            }`}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={currentPage >= totalPages - 1}
            onClick={(e) => {
              e.stopPropagation();
              goToPage(currentPage + 1, false);
            }}
            aria-label="Следующая страница"
            className={`fixed right-2.5 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/85 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 md:flex ${
              showBars ? 'opacity-70' : 'opacity-0 hover:opacity-85'
            }`}
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          {/* Бумажный лист / разворот со стопкой страниц по обрезу, колонтитулами и колонцифрами */}
          <div
            className="book-sheet-surface relative flex flex-col justify-between rounded-2xl py-3.5 transition-colors duration-300 sm:py-4"
            style={{
              paddingLeft: `${pagedMetrics.sheetPadX}px`,
              paddingRight: `${pagedMetrics.sheetPadX}px`,
            }}
          >
            {/* Сгиб корешка по центру разворота */}
            {pagedMetrics.isSpread && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-2 left-1/2 z-10 w-12 -translate-x-1/2"
                style={{ background: 'var(--spine-fold)' }}
              />
            )}

            {/* Верхние книжные колонтитулы */}
            <div
              aria-hidden="true"
              className="mb-2 flex h-5 items-center justify-between border-b border-paper-border/60 pb-1.5 font-literata text-[11px] italic text-paper-muted/80 select-none"
              style={{ width: `${pagedMetrics.viewportWidth + 4}px` }}
            >
              {pagedMetrics.isSpread ? (
                <>
                  <span className="max-w-[44%] truncate">
                    {meta.author} · {meta.title}
                  </span>
                  <span className="max-w-[44%] truncate text-right">
                    {activeSection?.title || meta.title}
                  </span>
                </>
              ) : (
                <span className="mx-auto max-w-[88%] truncate">
                  {activeSection?.title || meta.title}
                </span>
              )}
            </div>

            {/* Текстовые колонки страницы */}
            <div
              ref={pagedViewportRef}
              className="overflow-hidden px-[2px]"
              style={{
                width: `${pagedMetrics.viewportWidth + 4}px`,
                height: `${pagedMetrics.viewportHeight}px`,
              }}
            >
              <article
                ref={pagedFlowRef}
                lang={meta.lang || 'ru'}
                className={`book-prose book-paged-columns transition-transform duration-300 ease-out ${
                  settings.hyphens ? 'book-prose--hyphens' : 'book-prose--no-hyphens'
                } ${settings.focusMode ? 'book-focus-mode' : ''}`}
                style={{
                  width: `${pagedMetrics.viewportWidth}px`,
                  height: `${pagedMetrics.viewportHeight}px`,
                  columnWidth: `${pagedMetrics.colWidth}px`,
                  columnGap: `${pagedMetrics.gap}px`,
                  columnFill: 'auto',
                  transform: `translate3d(-${currentPage * pagedMetrics.stride}px, 0, 0)`,
                  fontFamily: fontCss,
                  fontSize: `${settings.fontSize}px`,
                  lineHeight: settings.lineHeight,
                  textAlign: settings.textAlign,
                }}
              >
                <BookBlocksRenderer
                  blocks={content.blocks}
                  binaries={content.binaries}
                  dropCap={settings.dropCap}
                  hyphens={settings.hyphens}
                  chapterPageBreak={settings.chapterPageBreak}
                  focusedBlockIndex={settings.focusMode ? currentBlockIndex : null}
                  ttsBlockIndex={ttsOpen ? ttsBlockIndex : null}
                  highlightsByBlock={highlightsByBlock}
                  pulsedBlockIndex={pulsedBlockIndex}
                  onOpenFootnote={handleOpenFootnote}
                  onInternalLinkClick={handleInternalLinkClick}
                  onOpenImage={(src, caption) => setLightboxImage({ src, caption })}
                  onOpenNotesDrawer={() => {
                    setDrawerTab('highlights');
                    setDrawerOpen(true);
                  }}
                />
              </article>
            </div>

            {/* Нижние колонцифры (номера левой и правой страниц разворота) */}
            <div
              aria-hidden="true"
              className="mt-2 flex h-5 items-center justify-between pt-1 font-literata text-xs tabular-nums text-paper-muted select-none"
              style={{ width: `${pagedMetrics.viewportWidth + 4}px` }}
            >
              {pagedMetrics.isSpread ? (
                <>
                  <span>{leftSheetNum}</span>
                  <span>{rightSheetNum ?? ''}</span>
                </>
              ) : (
                <span className="mx-auto">— {leftSheetNum} —</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Панель озвучки вслух (TTS) */}
      {ttsOpen && (
        <TtsPlayerBar
          blocks={content.blocks}
          startBlockIndex={currentBlockIndex}
          lang={meta.lang}
          onActiveBlockChange={handleTtsActiveBlock}
          onClose={() => {
            setTtsOpen(false);
            setTtsBlockIndex(null);
          }}
        />
      )}

      {/* Быстрый переход на страницу №... */}
      {pageJumpOpen && (
        <form
          onSubmit={handlePageJumpSubmit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPageJumpOpen(false);
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-16 right-4 z-50 flex items-center gap-2 rounded-2xl border border-paper-borderStrong bg-paper-elevated px-3.5 py-2.5 shadow-floating sm:right-8"
        >
          <label htmlFor="jump-page-input" className="text-xs text-paper-muted">
            Страница:
          </label>
          <input
            id="jump-page-input"
            type="number"
            min={1}
            max={maxJumpPage}
            autoFocus
            value={pageJumpInput}
            onChange={(e) => setPageJumpInput(e.target.value)}
            className="h-8 w-16 rounded-xl border border-paper-borderStrong bg-paper-panel px-2 text-center text-xs font-semibold tabular-nums text-paper-text focus:border-paper-accent focus:outline-none"
          />
          <span className="text-xs tabular-nums text-paper-muted">из {maxJumpPage}</span>
          <button
            type="submit"
            className="h-8 rounded-xl bg-paper-accent px-3 text-xs font-medium text-paper-accentText"
          >
            Перейти
          </button>
        </form>
      )}

      {/* Нижняя панель прогресса */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-paper-border bg-paper-bg/92 backdrop-blur-md transition-all duration-300 ${
          showBars
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-1.5 px-4 py-2.5 sm:px-8">
          <div className="flex items-center justify-between gap-3 text-xs text-paper-muted">
            <button
              type="button"
              onClick={() => setDetailsOpen(true)}
              className="inline-flex min-w-0 items-center gap-1.5 truncate font-literata hover:text-paper-text"
            >
              <Info className="h-3 w-3 shrink-0 text-paper-accent" />
              <span className="truncate">{activeSection?.title || meta.title}</span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
              {progress < 0.99 && (
                <span className="hidden text-paper-muted sm:inline">
                  ~{chapterMinutesLeft} мин в главе ·
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setPageJumpInput(
                    String(
                      settings.readingMode === 'paged'
                        ? leftSheetNum
                        : currentVirtualPaperPage
                    )
                  );
                  setPageJumpOpen((v) => !v);
                }}
                title="Нажмите, чтобы перейти на нужную страницу"
                className="rounded-lg px-1.5 py-0.5 font-medium text-paper-text transition-colors hover:bg-paper-panel hover:text-paper-accent"
              >
                {pageLabelText} · {percentText}
              </button>
            </div>
          </div>

          <input
            type="range"
            aria-label="Позиция чтения"
            min={0}
            max={settings.readingMode === 'paged' ? Math.max(0, totalPages - 1) : 1000}
            step={1}
            value={
              settings.readingMode === 'paged'
                ? currentPage
                : Math.round(progress * 1000)
            }
            onChange={handleSliderChange}
            className="book-slider w-full"
          />
        </div>
      </footer>

      {/* Плавающая панель выделения цитат, заметок и словаря */}
      {selectionState && (
        <SelectionToolbar
          selectedText={selectionState.text}
          rect={selectionState.rect}
          onSaveHighlight={async (color, note) => {
            await onAddHighlight({
              blockIndex: selectionState.blockIndex,
              sectionTitle: activeSection?.title || meta.title,
              text: selectionState.text,
              note,
              color,
            });
            window.getSelection()?.removeAllRanges();
            setSelectionState(null);
          }}
          onLookupWord={() => {
            const term = selectionState.text;
            window.getSelection()?.removeAllRanges();
            setSelectionState(null);
            setLookupTerm(term);
          }}
          onCopyQuote={() => {
            const formatted = `«${selectionState.text}» — ${meta.author}, «${meta.title}»`;
            void navigator.clipboard?.writeText(formatted);
            window.getSelection()?.removeAllRanges();
          }}
          onDownloadCard={() => {
            downloadQuoteCardPng({
              quote: selectionState.text,
              bookTitle: meta.title,
              author: meta.author,
              sectionTitle: activeSection?.title,
              themeId: settings.theme,
            });
            window.getSelection()?.removeAllRanges();
          }}
          onDismiss={() => {
            window.getSelection()?.removeAllRanges();
            setSelectionState(null);
          }}
        />
      )}

      {/* Толковый словарь и перевод слова */}
      {lookupTerm && (
        <WordLookupModal term={lookupTerm} onClose={() => setLookupTerm(null)} />
      )}

      {settingsOpen && (
        <ReaderSettingsPopover
          settings={settings}
          onUpdate={onUpdateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {drawerOpen && (
        <ReaderDrawer
          book={meta}
          themeId={settings.theme}
          activeTab={drawerTab}
          toc={content.toc}
          activeSectionId={activeSection?.id}
          bookmarks={bookmarks}
          highlights={highlights}
          onChangeTab={setDrawerTab}
          onJumpToBlock={(idx) => jumpToBlock(idx, false)}
          onAddCurrentBookmark={handleCreateBookmarkHere}
          onRemoveBookmark={onRemoveBookmark}
          onUpdateHighlightNote={onUpdateHighlightNote}
          onRemoveHighlight={onRemoveHighlight}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      {searchOpen && (
        <BookSearchModal
          blocks={content.blocks}
          toc={content.toc}
          onJumpToResult={(idx) => jumpToBlock(idx, true)}
          onClose={() => setSearchOpen(false)}
        />
      )}

      {detailsOpen && (
        <BookDetailsModal
          book={{
            ...meta,
            progress,
            currentBlockIndex,
            currentSectionTitle: activeSection?.title || meta.currentSectionTitle,
          }}
          allShelves={allShelves}
          isInsideReader
          onUpdateMetadata={onUpdateBookMetadata}
          onResetProgress={async (id) => {
            await onResetProgress(id);
            jumpToBlock(0, false);
          }}
          onDeleteBook={onDeleteBook}
          onClose={() => setDetailsOpen(false)}
        />
      )}

      {lightboxImage && (
        <ImageLightbox
          src={lightboxImage.src}
          caption={lightboxImage.caption}
          onClose={() => setLightboxImage(null)}
        />
      )}

      {hotkeysOpen && <HotkeysModal onClose={() => setHotkeysOpen(false)} />}

      {activeFootnote && (
        <FootnotePopover
          footnote={activeFootnote.footnote}
          anchorRect={activeFootnote.anchorRect}
          binaries={content.binaries}
          fontFamilyCss={fontCss}
          onClose={() => setActiveFootnote(null)}
        />
      )}
    </div>
  );
};
