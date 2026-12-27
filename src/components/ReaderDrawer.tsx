import React, { useEffect } from 'react';
import { Bookmark, BookmarkPlus, ListTree, Trash2, X } from 'lucide-react';
import { BookmarkItem, TocItem } from '../types/book';

export type DrawerTab = 'toc' | 'bookmarks';

interface ReaderDrawerProps {
  activeTab: DrawerTab;
  toc: TocItem[];
  activeSectionId?: string;
  bookmarks: BookmarkItem[];
  onChangeTab: (tab: DrawerTab) => void;
  onJumpToBlock: (blockIndex: number) => void;
  onAddCurrentBookmark: () => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onClose: () => void;
}

function formatBookmarkDate(ts: number): string {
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
              className={`w-full rounded-xl py-2.5 pr-3 text-left text-sm leading-snug transition-colors ${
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
  activeTab,
  toc,
  activeSectionId,
  bookmarks,
  onChangeTab,
  onJumpToBlock,
  onAddCurrentBookmark,
  onRemoveBookmark,
  onClose,
}) => {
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
        role="dialog"
        aria-label="Оглавление и закладки"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-l border-paper-border bg-paper-elevated shadow-floating"
      >
        {/* Заголовок и вкладки */}
        <div className="border-b border-paper-border px-5 pt-4 pb-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-literata text-lg font-semibold text-paper-text">
              Навигация по книге
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть шторку"
              className="rounded-lg p-1.5 text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-paper-panel p-1">
            <button
              type="button"
              onClick={() => onChangeTab('toc')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
                activeTab === 'toc'
                  ? 'bg-paper-elevated text-paper-accent shadow-warm'
                  : 'text-paper-muted hover:text-paper-text'
              }`}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>Оглавление</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('bookmarks')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
                activeTab === 'bookmarks'
                  ? 'bg-paper-elevated text-paper-accent shadow-warm'
                  : 'text-paper-muted hover:text-paper-text'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Закладки ({bookmarks.length})</span>
            </button>
          </div>
        </div>

        {/* Содержимое вкладок */}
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
          ) : (
            <div>
              <button
                type="button"
                onClick={onAddCurrentBookmark}
                className="mb-5 flex w-full items-center justify-center gap-2 rounded-xl bg-paper-accent px-4 py-2.5 text-sm font-medium text-paper-accentText shadow-warm transition-all hover:brightness-105"
              >
                <BookmarkPlus className="h-4 w-4" />
                <span>Добавить текущее место в закладки</span>
              </button>

              {bookmarks.length === 0 ? (
                <div className="my-10 rounded-2xl border border-paper-border bg-paper-panel/50 p-6 text-center">
                  <p className="font-literata text-base text-paper-text">
                    Закладок пока нет
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-paper-muted">
                    Сохраняйте важные мысли и любимые страницы одним нажатием — с фрагментом
                    текста и точным местом в главе.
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
                          {Math.round(bm.progress * 100)}% · {formatBookmarkDate(bm.createdAt)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onJumpToBlock(bm.blockIndex);
                          onClose();
                        }}
                        className="block w-full pr-7 text-left focus:outline-none"
                      >
                        <p className="font-literata text-sm italic leading-relaxed text-paper-text line-clamp-3">
                          «{bm.excerpt}»
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(bm.id)}
                        title="Удалить закладку"
                        aria-label="Удалить закладку"
                        className="absolute bottom-3 right-3 rounded-lg p-1.5 text-paper-muted opacity-70 transition-all hover:bg-paper-hover hover:text-paper-accent group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
