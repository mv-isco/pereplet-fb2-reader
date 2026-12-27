import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Download,
  Highlighter,
  ImageDown,
  ListTree,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { BookMeta, BookmarkItem, HighlightItem, ThemeId, TocItem } from '../types/book';
import { downloadHighlightsMarkdown, downloadQuoteCardPng } from '../lib/quoteCard';
import { stripSoftHyphens } from '../lib/ruHyphenator';
import { useFocusTrap } from '../lib/useFocusTrap';

export type DrawerTab = 'toc' | 'bookmarks' | 'highlights';

interface ReaderDrawerProps {
  book: Pick<BookMeta, 'title' | 'author'>;
  themeId: ThemeId;
  activeTab: DrawerTab;
  toc: TocItem[];
  activeSectionId?: string;
  bookmarks: BookmarkItem[];
  highlights: HighlightItem[];
  onChangeTab: (tab: DrawerTab) => void;
  onJumpToBlock: (blockIndex: number) => void;
  onAddCurrentBookmark: () => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onUpdateHighlightNote: (id: string, note: string) => Promise<void>;
  onRemoveHighlight: (id: string) => Promise<void>;
  onClose: () => void;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

const COLOR_DOT: Record<HighlightItem['color'], string> = {
  amber: '#D49A44',
  sage: '#72946C',
  terracotta: 'var(--accent)',
};

const TocTreeList: React.FC<{
  items: TocItem[];
  activeSectionId?: string;
  onSelect: (blockIndex: number) => void;
}> = ({ items, activeSectionId, onSelect }) => {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const isActive = item.id === activeSectionId;
        return (
          <li key={`${item.id}-${item.blockIndex}`}>
            <button
              type="button"
              onClick={() => onSelect(item.blockIndex)}
              style={{ paddingLeft: `${Math.min(4, item.level - 1) * 14 + 12}px` }}
              className={`min-h-[42px] w-full rounded-xl py-2.5 pr-3 text-left text-sm leading-snug transition-colors ${
                isActive
                  ? 'bg-paper-accentSoft font-medium text-paper-accent'
                  : 'text-paper-text hover:bg-paper-panel'
              }`}
            >
              <span className="font-literata">{item.title}</span>
            </button>
            {item.children.length > 0 && (
              <div className="mt-0.5">
                <TocTreeList
                  items={item.children}
                  activeSectionId={activeSectionId}
                  onSelect={onSelect}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export const ReaderDrawer: React.FC<ReaderDrawerProps> = ({
  book,
  themeId,
  activeTab,
  toc,
  activeSectionId,
  bookmarks,
  highlights,
  onChangeTab,
  onJumpToBlock,
  onAddCurrentBookmark,
  onRemoveBookmark,
  onUpdateHighlightNote,
  onRemoveHighlight,
  onClose,
}) => {
  const asideRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  useFocusTrap(asideRef, true);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <aside
        ref={asideRef}
        role="dialog"
        aria-modal="true"
        aria-label="Оглавление, закладки и конспект"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
          touchStartX.current = null;
          if (dx > 64) onClose();
        }}
        className="flex h-full w-[min(26rem,calc(100vw-2.75rem))] flex-col border-l border-paper-border bg-paper-elevated shadow-floating"
      >
        {/* Заголовок и 3 семантические вкладки */}
        <div className="border-b border-paper-border px-4 pt-4 pb-3 sm:px-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-literata text-lg font-semibold text-paper-text">
              Содержание и конспект
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть шторку"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Вкладки навигации по книге"
            className="grid grid-cols-3 gap-1 rounded-xl bg-paper-panel p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'toc'}
              onClick={() => onChangeTab('toc')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-all ${
                activeTab === 'toc'
                  ? 'bg-paper-elevated text-paper-accent shadow-warm'
                  : 'text-paper-muted hover:text-paper-text'
              }`}
            >
              <ListTree className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Главы</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bookmarks'}
              onClick={() => onChangeTab('bookmarks')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-all ${
                activeTab === 'bookmarks'
                  ? 'bg-paper-elevated text-paper-accent shadow-warm'
                  : 'text-paper-muted hover:text-paper-text'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Закладки ({bookmarks.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'highlights'}
              onClick={() => onChangeTab('highlights')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-all ${
                activeTab === 'highlights'
                  ? 'bg-paper-elevated text-paper-accent shadow-warm'
                  : 'text-paper-muted hover:text-paper-text'
              }`}
            >
              <Highlighter className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Цитаты ({highlights.length})</span>
            </button>
          </div>
        </div>

        {/* Содержимое выбранной вкладки */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {activeTab === 'toc' ? (
            toc.length === 0 ? (
              <div className="my-12 text-center text-sm text-paper-muted">
                В этой книге нет размеченного оглавления.
              </div>
            ) : (
              <TocTreeList
                items={toc}
                activeSectionId={activeSectionId}
                onSelect={(blockIndex) => {
                  onJumpToBlock(blockIndex);
                  onClose();
                }}
              />
            )
          ) : activeTab === 'bookmarks' ? (
            <div>
              <button
                type="button"
                onClick={onAddCurrentBookmark}
                className="mb-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-paper-accent px-4 py-2.5 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105"
              >
                <BookmarkPlus className="h-4 w-4" />
                <span>Заложить открытую страницу</span>
              </button>

              {bookmarks.length === 0 ? (
                <div className="my-10 rounded-2xl border border-paper-border bg-paper-panel/50 p-6 text-center">
                  <p className="font-literata text-base text-paper-text">Закладок пока нет</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-paper-muted">
                    Сохраняйте нужные страницы одним нажатием — с фрагментом текста и точным местом
                    в главе.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {bookmarks.map((bm) => (
                    <li
                      key={bm.id}
                      className="group relative rounded-2xl border border-paper-border bg-paper-panel/70 p-4 transition-colors hover:bg-paper-panel"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-paper-muted">
                        <span className="truncate font-medium text-paper-accent">
                          {bm.sectionTitle}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {Math.round(bm.progress * 100)}% · {formatDate(bm.createdAt)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onJumpToBlock(bm.blockIndex);
                          onClose();
                        }}
                        className="block w-full pr-8 text-left focus:outline-none"
                      >
                        <p className="font-literata text-sm italic leading-relaxed text-paper-text line-clamp-3">
                          «{stripSoftHyphens(bm.excerpt)}»
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(bm.id)}
                        title="Удалить закладку"
                        aria-label="Удалить закладку"
                        className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-accent"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            /* Вкладка «Цитаты и заметки» */
            <div>
              {highlights.length > 0 && (
                <button
                  type="button"
                  onClick={() => downloadHighlightsMarkdown(book, highlights)}
                  className="mb-5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-panel px-4 py-2 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
                >
                  <Download className="h-3.5 w-3.5 text-paper-accent" />
                  <span>Скачать конспект в Markdown (.md)</span>
                </button>
              )}

              {highlights.length === 0 ? (
                <div className="my-10 rounded-2xl border border-paper-border bg-paper-panel/50 p-6 text-center">
                  <p className="font-literata text-base text-paper-text">Конспект пока пуст</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-paper-muted">
                    Выделите любую фразу в тексте книги, чтобы отметить её цветным маркером,
                    оставить заметку на полях или сохранить открытку с цитатой.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {highlights.map((hl) => {
                    const isEditing = editingNoteId === hl.id;
                    return (
                      <li
                        key={hl.id}
                        className="rounded-2xl border border-paper-border bg-paper-panel/70 p-4 transition-colors hover:bg-paper-panel"
                      >
                        <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-paper-muted">
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-paper-text">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: COLOR_DOT[hl.color] }}
                            />
                            <span className="truncate">{hl.sectionTitle}</span>
                          </span>
                          <span className="shrink-0 tabular-nums">{formatDate(hl.createdAt)}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onJumpToBlock(hl.blockIndex);
                            onClose();
                          }}
                          className="block w-full text-left focus:outline-none"
                        >
                          <p className="font-literata text-sm italic leading-relaxed text-paper-text">
                            «{stripSoftHyphens(hl.text)}»
                          </p>
                        </button>

                        {hl.note && !isEditing && (
                          <p className="mt-2.5 rounded-xl bg-paper-elevated px-3 py-2 text-xs leading-relaxed text-paper-text">
                            {hl.note}
                          </p>
                        )}

                        {isEditing && (
                          <div className="mt-2.5">
                            <textarea
                              rows={2}
                              autoFocus
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              placeholder="Заметка к цитате…"
                              className="w-full resize-none rounded-xl border border-paper-borderStrong bg-paper-elevated p-2 text-xs text-paper-text focus:border-paper-accent focus:outline-none"
                            />
                            <div className="mt-1.5 flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="px-2 py-1 text-xs text-paper-muted hover:text-paper-text"
                              >
                                Отмена
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await onUpdateHighlightNote(hl.id, draftNote);
                                  setEditingNoteId(null);
                                }}
                                className="rounded-lg bg-paper-accent px-3 py-1 text-xs font-medium text-paper-accentText"
                              >
                                Сохранить
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="mt-3 flex items-center justify-end gap-1 border-t border-paper-border pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(hl.id);
                              setDraftNote(hl.note || '');
                            }}
                            title="Редактировать заметку"
                            aria-label="Редактировать заметку"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-text"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadQuoteCardPng({
                                quote: hl.text,
                                bookTitle: book.title,
                                author: book.author,
                                sectionTitle: hl.sectionTitle,
                                themeId,
                              })
                            }
                            title="Скачать открытку PNG"
                            aria-label="Скачать открытку PNG"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-text"
                          >
                            <ImageDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveHighlight(hl.id)}
                            title="Удалить цитату"
                            aria-label="Удалить цитату"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-accent"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
