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
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Info,
  ListTree,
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
import { stripSoftHyphens } from '../lib/ruHyphenator';
import { BookBlocksRenderer } from './BookBlocksRenderer';
import { BookDetailsModal } from './BookDetailsModal';
import { BookSearchModal } from './BookSearchModal';
import { FootnotePopover } from './FootnotePopover';
import { HotkeysModal } from './HotkeysModal';
import { ImageLightbox } from './ImageLightbox';
import { ReaderSettingsPopover } from './ReaderSettingsPopover';
import { DrawerTab, ReaderDrawer } from './ReaderDrawer';
import { SelectionToolbar } from './SelectionToolbar';

interface ReaderViewProps {
  meta: BookMeta;
  content: BookContent;
  settings: ReaderSettings;
  bookmarks: BookmarkItem[];
  highlights: HighlightItem[];
  onBackToShelf: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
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
  settings,
  bookmarks,
  highlights,
  onBackToShelf,
  onUpdateSettings,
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
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption?: string;
  } | null>(null);
  const [activeFootnote, setActiveFootnote] = useState<{
    footnote: FootnoteItem;
    anchorRect: DOMRect;
  } | null>(null);

  // Выделение текста для цитат и маркеров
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

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const currentBlockRef = useRef(currentBlockIndex);
  currentBlockRef.current = currentBlockIndex;
  const restoredInitialRef = useRef(false);

  const flatSections = useMemo(
    () => flattenTocWithBounds(content.toc, content.blocks.length),
    [content.toc, content.blocks.length]
  );

  // Предрасчёт кумулятивного количества слов для живого оценки времени до конца главы
  const cumulativeWords = useMemo(() => {
    const arr = new Array<number>(content.blocks.length + 1);
    arr[0] = 0;
    for (let i = 0; i < content.blocks.length; i++) {
      const txt = content.blocks[i].plainText;
      const w = txt ? txt.trim().split(/\s+/).filter(Boolean).length : 0;
      arr[i + 1] = arr[i] + w;
    }
    return arr;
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
      if (existing) {
        existing.push(hl);
      } else {
        map.set(hl.blockIndex, [hl]);
      }
    }
    return map;
  }, [highlights]);

  const fontCss = useMemo(
    () => getFontCssFamily(settings.fontFamily),
    [settings.fontFamily]
  );

  // Точная геометрия постраничного режима без субпиксельного обрезания на мобильных
  const pagedMetrics = useMemo(() => {
    const isMobile = stageSize.width < 768;
    const horizontalPad = isMobile ? 40 : 144;
    const verticalPad = stageSize.height >= 700 ? 126 : 96;
    const availW = Math.max(260, Math.floor(stageSize.width - horizontalPad));
    const availH = Math.max(260, Math.floor(stageSize.height - verticalPad));

    const isSpread = !isMobile && settings.twoPageSpread && availW >= 940;
    if (isSpread) {
      const gap = 64;
      const desiredTotal = Math.min(availW, settings.columnWidth * 2 + gap);
      const colWidth = Math.max(300, Math.floor((desiredTotal - gap) / 2));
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
        colUnit,
        stride,
      };
    } else {
      const gap = 48;
      const colWidth = Math.max(240, Math.floor(Math.min(availW, settings.columnWidth)));
      const colUnit = colWidth + gap;
      return {
        isSpread: false,
        colsPerView: 1,
        colWidth,
        gap,
        viewportWidth: colWidth,
        viewportHeight: availH,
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
      const computedPages = Math.max(1, Math.ceil(rawCols / pagedMetrics.colsPerView));
      setTotalPages(computedPages);

      const anchorBlock =
        typeof preserveBlockIndex === 'number'
          ? preserveBlockIndex
          : currentBlockRef.current;
      const nextPage =
        anchorBlock <= 0 ? 0 : getPageForBlock(anchorBlock, computedPages);

      setCurrentPage(nextPage);
      const nextProgress =
        computedPages <= 1 ? 1 : nextPage / Math.max(1, computedPages - 1);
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
    Boolean(lightboxImage) ||
    Boolean(activeFootnote);

  const goToPage = useCallback(
    (targetPage: number, hideChrome = false) => {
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
    [totalPages, anyModalOpen, syncVisibleBlockOnPage]
  );

  const jumpToBlock = useCallback(
    (blockIdx: number, pulse = false) => {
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
    [content.blocks.length, settings.readingMode, getPageForBlock, totalPages]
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

  // Скролл с бинарным поиском O(log N) для плавной работы на книгах в 10 000+ абзацев
  const lastScrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    if (settings.readingMode !== 'scroll') return;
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
      const isAtVeryBottom = scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight) <= 20;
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

      // Верхняя треть экрана (35%) даёт точное и живое обновление текущей главы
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

  // Закладки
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

  // Глобальная клавиатурная навигация (в обоих режимах!) и быстрые клавиши
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+F / Cmd+F всегда открывает встроенный поиск по всей книге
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
      if ((e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'а') && !e.ctrlKey && !e.metaKey) {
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
        // Глобальная клавиатурная прокрутка в режиме «Свиток» без необходимости кликать в контейнер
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
  ]);

  // Обработка выделения текста мышью/пальцем для цитат и маркеров
  const checkTextSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      return;
    }
    const clean = stripSoftHyphens(sel.toString()).replace(/\s+/g, ' ').trim();
    if (clean.length < 3) return;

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

  // Очистка буфера обмена от мягких переносов (\u00AD) при стандартном Ctrl+C
  const handleCopyEvent = useCallback((e: React.ClipboardEvent) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const cleaned = stripSoftHyphens(sel.toString());
    if (cleaned !== sel.toString()) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', cleaned);
    }
  }, []);

  // Свайп-перелистывание страниц на сенсорных экранах
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchSwipeRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      // Проверяем, не выделил ли пользователь текст долгим нажатием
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

        if (dx < 0) {
          goToPage(currentPage + 1, true);
        } else {
          goToPage(currentPage - 1, true);
        }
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
      settingsOpen,
      activeFootnote,
      settings.readingMode,
      currentPage,
      goToPage,
      checkTextSelection,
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

  const showBars = chromeVisible || anyModalOpen;
  const percentText = `${Math.round(progress * 100)}%`;

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseUp={checkTextSelection}
      onCopy={handleCopyEvent}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative h-screen w-screen overflow-hidden bg-paper-bg text-paper-text transition-colors duration-300"
    >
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
          {/* Кнопка возврата на полку (40px+ с явным aria-label) */}
          <button
            type="button"
            onClick={onBackToShelf}
            aria-label="Вернуться на книжную полку"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-2 rounded-xl px-2.5 text-sm font-medium text-paper-text transition-colors hover:bg-paper-panel"
          >
            <ArrowLeft className="h-4 w-4 text-paper-accent" />
            <span className="hidden sm:inline">На полку</span>
          </button>

          {/* Название книги — клик открывает паспорт «Об издании» */}
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            title="Об издании и аннотация"
            className="min-w-0 flex-1 rounded-xl px-2 py-1 text-center transition-colors hover:bg-paper-panel/70"
          >
            <span className="block truncate font-literata text-sm font-semibold text-paper-text sm:text-base">
              {meta.title}
            </span>
            <span className="block truncate text-[11px] text-paper-muted">
              {meta.author}
            </span>
          </button>

          {/* Кнопки управления с комфортными зонами нажатия (40×40px) */}
          <div className="flex shrink-0 items-center gap-1">
            {/* Быстрый переключатель тем на широких экранах */}
            <div
              className="mr-1 hidden items-center gap-0.5 rounded-full bg-paper-panel p-1 lg:flex"
              role="radiogroup"
              aria-label="Быстрый выбор темы"
            >
              {THEMES.map((t) => {
                const active = t.id === settings.theme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`Тема: ${t.name}`}
                    title={t.name}
                    onClick={() => onUpdateSettings({ theme: t.id as ThemeId })}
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

            {/* Быстрая закладка */}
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

            {/* Оглавление, закладки и цитаты */}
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

            {/* Справка по клавишам на десктопе */}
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
            }`}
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
        /* Постраничный режим */
        <div
          onClick={handleStageClick}
          className="relative flex h-full w-full items-center justify-center select-text"
        >
          {/* Боковые стрелки перелистывания — только на планшетах и десктопах (на телефонах свайп и тап по краям, без наложения на буквы) */}
          <button
            type="button"
            disabled={currentPage <= 0}
            onClick={(e) => {
              e.stopPropagation();
              goToPage(currentPage - 1, false);
            }}
            aria-label="Предыдущая страница"
            className={`fixed left-3 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/85 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 md:flex ${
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
            className={`fixed right-3 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/85 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 md:flex ${
              showBars ? 'opacity-70' : 'opacity-0 hover:opacity-85'
            }`}
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          {pagedMetrics.isSpread && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-10 left-1/2 z-10 w-12 -translate-x-1/2"
              style={{ background: 'var(--spine-fold)' }}
            />
          )}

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
              }`}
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
        </div>
      )}

      {/* Нижняя панель прогресса с живым временем до конца главы */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-paper-border bg-paper-bg/92 backdrop-blur-md transition-all duration-300 ${
          showBars
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-1.5 px-4 py-3 sm:px-8">
          <div className="flex items-center justify-between gap-3 text-xs text-paper-muted">
            <button
              type="button"
              onClick={() => setDetailsOpen(true)}
              className="inline-flex min-w-0 items-center gap-1.5 truncate font-literata hover:text-paper-text"
            >
              <Info className="h-3 w-3 shrink-0 text-paper-accent" />
              <span className="truncate">{activeSection?.title || meta.title}</span>
            </button>
            <span className="shrink-0 font-medium tabular-nums text-paper-text">
              {progress < 0.99 && (
                <span className="mr-1.5 font-normal text-paper-muted">
                  ~{chapterMinutesLeft} мин в главе ·
                </span>
              )}
              {settings.readingMode === 'paged'
                ? `Стр. ${currentPage + 1}/${totalPages} · ${percentText}`
                : percentText}
            </span>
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

      {/* Плавающая панель выделения цитат и заметок */}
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

      {/* Всплывающая панель / мобильная нижняя шторка настроек */}
      {settingsOpen && (
        <ReaderSettingsPopover
          settings={settings}
          onUpdate={onUpdateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Боковая шторка: Главы, Закладки, Цитаты */}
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

      {/* Поиск по книге */}
      {searchOpen && (
        <BookSearchModal
          blocks={content.blocks}
          toc={content.toc}
          onJumpToResult={(idx) => jumpToBlock(idx, true)}
          onClose={() => setSearchOpen(false)}
        />
      )}

      {/* Паспорт книги */}
      {detailsOpen && (
        <BookDetailsModal
          book={{
            ...meta,
            progress,
            currentBlockIndex,
            currentSectionTitle: activeSection?.title || meta.currentSectionTitle,
          }}
          isInsideReader
          onResetProgress={async (id) => {
            await onResetProgress(id);
            jumpToBlock(0, false);
          }}
          onDeleteBook={onDeleteBook}
          onClose={() => setDetailsOpen(false)}
        />
      )}

      {/* Просмотр иллюстраций */}
      {lightboxImage && (
        <ImageLightbox
          src={lightboxImage.src}
          caption={lightboxImage.caption}
          onClose={() => setLightboxImage(null)}
        />
      )}

      {/* Шпаргалка горячих клавиш */}
      {hotkeysOpen && <HotkeysModal onClose={() => setHotkeysOpen(false)} />}

      {/* Всплывающее окошко сноски */}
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
