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
  ListTree,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BookContent,
  BookMeta,
  BookmarkItem,
  FootnoteItem,
  ReaderSettings,
  ThemeId,
  TocItem,
} from '../types/book';
import { THEMES, getFontCssFamily } from '../lib/themes';
import { BookBlocksRenderer } from './BookBlocksRenderer';
import { FootnotePopover } from './FootnotePopover';
import { ReaderSettingsPopover } from './ReaderSettingsPopover';
import { DrawerTab, ReaderDrawer } from './ReaderDrawer';

interface ReaderViewProps {
  meta: BookMeta;
  content: BookContent;
  settings: ReaderSettings;
  bookmarks: BookmarkItem[];
  onBackToShelf: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onSaveProgress: (data: {
    progress: number;
    currentBlockIndex: number;
    currentSectionId?: string;
    currentSectionTitle?: string;
  }) => void;
  onAddBookmark: (data: {
    blockIndex: number;
    progress: number;
    sectionTitle: string;
    excerpt: string;
  }) => Promise<void>;
  onRemoveBookmark: (id: string) => Promise<void>;
}

interface FlatSection {
  id: string;
  title: string;
  blockIndex: number;
}

function flattenToc(items: TocItem[], out: FlatSection[] = []): FlatSection[] {
  for (const item of items) {
    out.push({ id: item.id, title: item.title, blockIndex: item.blockIndex });
    if (item.children.length > 0) {
      flattenToc(item.children, out);
    }
  }
  return out;
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  meta,
  content,
  settings,
  bookmarks,
  onBackToShelf,
  onUpdateSettings,
  onSaveProgress,
  onAddBookmark,
  onRemoveBookmark,
}) => {
  const [chromeVisible, setChromeVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('toc');
  const [activeFootnote, setActiveFootnote] = useState<{
    footnote: FootnoteItem;
    anchorRect: DOMRect;
  } | null>(null);

  // Текущая позиция
  const [currentBlockIndex, setCurrentBlockIndex] = useState<number>(
    meta.currentBlockIndex || 0
  );
  const [progress, setProgress] = useState<number>(meta.progress || 0);

  // Параметры постраничного режима
  const stageRef = useRef<HTMLDivElement>(null);
  const pagedViewportRef = useRef<HTMLDivElement>(null);
  const pagedFlowRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const currentBlockRef = useRef(currentBlockIndex);
  currentBlockRef.current = currentBlockIndex;
  const restoredInitialRef = useRef(false);

  const flatSections = useMemo(() => flattenToc(content.toc), [content.toc]);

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

  const fontCss = useMemo(
    () => getFontCssFamily(settings.fontFamily),
    [settings.fontFamily]
  );

  // Геометрия постраничного режима
  const pagedMetrics = useMemo(() => {
    const horizontalPad = stageSize.width >= 768 ? 140 : 44;
    const verticalPad = stageSize.height >= 700 ? 124 : 88;
    const availW = Math.max(280, stageSize.width - horizontalPad);
    const availH = Math.max(280, stageSize.height - verticalPad);

    const isSpread = settings.twoPageSpread && availW >= 940;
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
      const colWidth = Math.max(260, Math.min(availW, settings.columnWidth));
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

  // Отслеживание размера окна/сцены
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
    if (stageRef.current) {
      observer.observe(stageRef.current);
    }
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // Вычисление страницы по индексу блока в постраничном режиме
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
      const colIndex = Math.floor((relLeft + 6) / pagedMetrics.colUnit);
      const pageIdx = Math.floor(colIndex / pagedMetrics.colsPerView);
      return Math.max(0, Math.min(pagesCount - 1, pageIdx));
    },
    [pagedMetrics.colUnit, pagedMetrics.colsPerView]
  );

  // Пересчёт общего количества страниц и удержание текущего абзаца при ресайзе/смене шрифта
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

  // При изменении параметров верстки в постраничном режиме — пересчитываем страницы
  useLayoutEffect(() => {
    if (settings.readingMode !== 'paged') return;
    const anchor = currentBlockRef.current;
    const raf = requestAnimationFrame(() => {
      recalculatePages(anchor);
    });
    const timer = window.setTimeout(() => {
      recalculatePages(anchor);
    }, 180);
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

  // Восстановление позиции в режиме вертикальной прокрутки (при открытии книги или переключении из страниц)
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

  // Определение первого видимого блока в постраничном режиме после перелистывания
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
          if (firstVisibleIdx === null) {
            firstVisibleIdx = idx;
          }
          if (el.tagName === 'HEADER') {
            prominentHeadingIdx = idx;
          }
        }
      }
    }

    const foundIdx =
      prominentHeadingIdx ?? firstVisibleIdx ?? currentBlockRef.current;
    const nextProgress = pagesCount <= 1 ? 1 : pageIdx / Math.max(1, pagesCount - 1);
    setCurrentBlockIndex(foundIdx);
    setProgress(nextProgress);
  }, []);

  const goToPage = useCallback(
    (targetPage: number, hideChrome = false) => {
      const clamped = Math.max(0, Math.min(totalPages - 1, targetPage));
      setCurrentPage(clamped);
      setActiveFootnote(null);
      if (hideChrome && !settingsOpen && !drawerOpen) {
        setChromeVisible(false);
      }
      // После завершения CSS-перехода считываем видимый блок
      window.setTimeout(() => {
        syncVisibleBlockOnPage(clamped, totalPages);
      }, 290);
    },
    [totalPages, settingsOpen, drawerOpen, syncVisibleBlockOnPage]
  );

  // Переход к конкретному блоку (из оглавления, закладок или внутренней ссылки)
  const jumpToBlock = useCallback(
    (blockIdx: number) => {
      const clamped = Math.max(0, Math.min(content.blocks.length - 1, blockIdx));
      setCurrentBlockIndex(clamped);
      setActiveFootnote(null);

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

  // Обработка клика по внутренним ссылкам (#anchor)
  const handleInternalLinkClick = useCallback(
    (targetId: string) => {
      if (content.notes[targetId]) {
        return;
      }
      const blockByAnchor = content.blocks.find(
        (b) => ('anchorId' in b && b.anchorId === targetId) || b.sectionId === targetId
      );
      if (blockByAnchor) {
        jumpToBlock(blockByAnchor.index);
      }
    },
    [content.notes, content.blocks, jumpToBlock]
  );

  // Обработчик скролла в режиме «Прокрутка»
  const lastScrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    if (settings.readingMode !== 'scroll') return;
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    const st = scroller.scrollTop;
    const delta = st - lastScrollTopRef.current;
    lastScrollTopRef.current = st;

    if (activeFootnote) {
      setActiveFootnote(null);
    }

    if (delta > 14 && st > 90 && !settingsOpen && !drawerOpen) {
      setChromeVisible(false);
    }

    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const ratio = Math.min(1, Math.max(0, scroller.scrollTop / maxScroll));
      setProgress(ratio);

      if (scroller.scrollTop <= 20) {
        setCurrentBlockIndex(0);
        return;
      }

      const nodes = scroller.querySelectorAll<HTMLElement>('[data-block-index]');
      const thresholdY = 110;
      let visibleIdx = currentBlockRef.current;

      for (let i = 0; i < nodes.length; i++) {
        const rect = nodes[i].getBoundingClientRect();
        if (rect.bottom > thresholdY) {
          const parsed = Number(nodes[i].getAttribute('data-block-index'));
          if (!Number.isNaN(parsed)) {
            visibleIdx = parsed;
          }
          break;
        }
      }
      setCurrentBlockIndex(visibleIdx);
    });
  }, [settings.readingMode, activeFootnote, settingsOpen, drawerOpen]);

  // Автосохранение прогресса в IndexedDB (с мягким debounce)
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

  // Клавиатурная навигация в постраничном режиме
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || drawerOpen || activeFootnote) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (settings.readingMode === 'paged') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          goToPage(currentPage + 1, true);
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          goToPage(currentPage - 1, true);
        } else if (e.key === ' ') {
          e.preventDefault();
          if (e.shiftKey) {
            goToPage(currentPage - 1, true);
          } else {
            goToPage(currentPage + 1, true);
          }
        } else if (e.key === 'Home') {
          e.preventDefault();
          goToPage(0, false);
        } else if (e.key === 'End') {
          e.preventDefault();
          goToPage(totalPages - 1, false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    settings.readingMode,
    settingsOpen,
    drawerOpen,
    activeFootnote,
    currentPage,
    totalPages,
    goToPage,
  ]);

  // Появление панелей при наведении курсора к верхнему или нижнему краю окна
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    const nearTop = e.clientY <= 68;
    const nearBottom = e.clientY >= window.innerHeight - 76;
    if (nearTop || nearBottom) {
      setChromeVisible(true);
    }
  }, []);

  // Клик по области чтения (перелистывание по краям в постраничном режиме / показ панелей в центре)
  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // Не реагируем, если пользователь выделяет текст мышью
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) {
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
    [settingsOpen, activeFootnote, settings.readingMode, currentPage, goToPage]
  );

  // Открытие всплывающей сноски
  const handleOpenFootnote = useCallback(
    (noteId: string, anchorEl: HTMLElement) => {
      const note = content.notes[noteId];
      if (!note) return;
      const rect = anchorEl.getBoundingClientRect();
      setActiveFootnote({ footnote: note, anchorRect: rect });
    },
    [content.notes]
  );

  // Закладки на текущем месте
  const nearbyBookmark = useMemo(
    () => bookmarks.find((b) => Math.abs(b.blockIndex - currentBlockIndex) <= 2),
    [bookmarks, currentBlockIndex]
  );

  const buildCurrentExcerpt = useCallback((): string => {
    for (let i = currentBlockIndex; i < content.blocks.length; i++) {
      const text = content.blocks[i].plainText.trim();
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

  // Перемотка ползунком прогресса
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

  const showBars = chromeVisible || settingsOpen || drawerOpen || Boolean(activeFootnote);
  const percentText = `${Math.round(progress * 100)}%`;

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      className="relative h-screen w-screen overflow-hidden bg-paper-bg text-paper-text transition-colors duration-300"
    >
      {/* Верхняя панель (Режим погружения) */}
      <header
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 top-0 z-40 border-b border-paper-border bg-paper-bg/92 backdrop-blur-md transition-all duration-300 ${
          showBars
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
          {/* Кнопка возврата на полку */}
          <button
            type="button"
            onClick={onBackToShelf}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-medium text-paper-text transition-colors hover:bg-paper-panel"
          >
            <ArrowLeft className="h-4 w-4 text-paper-accent" />
            <span className="hidden sm:inline">На полку</span>
          </button>

          {/* Название книги и автор */}
          <div className="min-w-0 flex-1 text-center">
            <h1 className="truncate font-literata text-sm font-semibold text-paper-text sm:text-base">
              {meta.title}
            </h1>
            <p className="truncate text-[11px] text-paper-muted">{meta.author}</p>
          </div>

          {/* Управление: темы, закладка, оглавление, настройки */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* Быстрый переключатель тем */}
            <div
              className="hidden items-center gap-1 rounded-full bg-paper-panel p-1 sm:flex"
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
                    title={`Тема: ${t.name}`}
                    onClick={() => onUpdateSettings({ theme: t.id as ThemeId })}
                    className={`h-5 w-5 rounded-full transition-transform ${
                      active ? 'scale-110 ring-2 ring-paper-accent' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: t.bg,
                      boxShadow: 'inset 0 0 0 1px rgba(120, 100, 80, 0.3)',
                    }}
                  />
                );
              })}
            </div>

            {/* Быстрая закладка */}
            <button
              type="button"
              onClick={handleToggleBookmarkHere}
              title={
                nearbyBookmark
                  ? 'Убрать закладку с этой страницы'
                  : 'Добавить закладку на этом месте'
              }
              aria-label="Закладка на текущем месте"
              className={`rounded-xl p-2 transition-colors ${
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

            {/* Оглавление и список закладок */}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setDrawerTab('toc');
                setDrawerOpen(true);
              }}
              title="Оглавление и закладки"
              aria-label="Оглавление и закладки"
              className="rounded-xl p-2 text-paper-text transition-colors hover:bg-paper-panel"
            >
              <ListTree className="h-4 w-4" />
            </button>

            {/* Настройки чтения */}
            <button
              type="button"
              data-settings-trigger="true"
              onClick={() => setSettingsOpen((prev) => !prev)}
              title="Настройки чтения"
              aria-label="Настройки чтения"
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                settingsOpen
                  ? 'bg-paper-accentSoft text-paper-accent'
                  : 'text-paper-text hover:bg-paper-panel'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden md:inline">Настройки</span>
            </button>
          </div>
        </div>
      </header>

      {/* Область чтения */}
      {settings.readingMode === 'scroll' ? (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onClick={handleStageClick}
          className="h-full w-full overflow-y-auto overflow-x-hidden px-5 pt-20 pb-28 sm:px-10 sm:pt-24 sm:pb-32"
        >
          <article
            lang={meta.lang || 'ru'}
            className={`book-prose mx-auto transition-[max-width] duration-200 ${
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
              onOpenFootnote={handleOpenFootnote}
              onInternalLinkClick={handleInternalLinkClick}
            />
          </article>
        </div>
      ) : (
        /* Постраничный режим */
        <div
          onClick={handleStageClick}
          className="relative flex h-full w-full items-center justify-center select-text"
        >
          {/* Ненавязчивые кнопки перелистывания по краям */}
          <button
            type="button"
            disabled={currentPage <= 0}
            onClick={(e) => {
              e.stopPropagation();
              goToPage(currentPage - 1, false);
            }}
            aria-label="Предыдущая страница"
            className={`group fixed left-2 top-1/2 z-20 -translate-y-1/2 rounded-full p-2.5 text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/80 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 sm:left-4 ${
              showBars ? 'opacity-70' : 'opacity-0 hover:opacity-80'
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
            className={`group fixed right-2 top-1/2 z-20 -translate-y-1/2 rounded-full p-2.5 text-paper-muted transition-opacity duration-200 hover:bg-paper-panel/80 hover:text-paper-text disabled:pointer-events-none disabled:opacity-0 sm:right-4 ${
              showBars ? 'opacity-70' : 'opacity-0 hover:opacity-80'
            }`}
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          {/* Линия корешка посередине при развороте из 2 страниц */}
          {pagedMetrics.isSpread && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-10 left-1/2 z-10 w-12 -translate-x-1/2"
              style={{ background: 'var(--spine-fold)' }}
            />
          )}

          {/* Окно страницы / разворота */}
          <div
            ref={pagedViewportRef}
            className="overflow-hidden"
            style={{
              width: `${pagedMetrics.viewportWidth}px`,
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
                onOpenFootnote={handleOpenFootnote}
                onInternalLinkClick={handleInternalLinkClick}
              />
            </article>
          </div>
        </div>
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
        <div className="mx-auto flex max-w-4xl flex-col gap-1.5 px-5 py-3 sm:px-8">
          <div className="flex items-center justify-between gap-4 text-xs text-paper-muted">
            <span className="truncate font-literata">
              {activeSection?.title || meta.title}
            </span>
            <span className="shrink-0 font-medium tabular-nums text-paper-text">
              {settings.readingMode === 'paged'
                ? `Стр. ${currentPage + 1} из ${totalPages} · ${percentText}`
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

      {/* Всплывающая панель настроек */}
      {settingsOpen && (
        <ReaderSettingsPopover
          settings={settings}
          onUpdate={onUpdateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Боковая шторка: Оглавление и Закладки */}
      {drawerOpen && (
        <ReaderDrawer
          activeTab={drawerTab}
          toc={content.toc}
          activeSectionId={activeSection?.id}
          bookmarks={bookmarks}
          onChangeTab={setDrawerTab}
          onJumpToBlock={jumpToBlock}
          onAddCurrentBookmark={handleCreateBookmarkHere}
          onRemoveBookmark={onRemoveBookmark}
          onClose={() => setDrawerOpen(false)}
        />
      )}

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
