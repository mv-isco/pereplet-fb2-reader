import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { BookBlock, TocItem } from '../types/book';
import { stripSoftHyphens } from '../lib/ruHyphenator';
import { useFocusTrap } from '../lib/useFocusTrap';

interface BookSearchModalProps {
  blocks: BookBlock[];
  toc: TocItem[];
  onJumpToResult: (blockIndex: number) => void;
  onClose: () => void;
}

interface SearchHit {
  blockIndex: number;
  sectionTitle: string;
  before: string;
  match: string;
  after: string;
}

function buildSectionTitleMap(
  items: TocItem[],
  blocksCount: number
): (blockIdx: number) => string {
  const flat: { title: string; blockIndex: number }[] = [];
  const walk = (list: TocItem[]) => {
    for (const item of list) {
      flat.push({ title: item.title, blockIndex: item.blockIndex });
      if (item.children.length > 0) walk(item.children);
    }
  };
  walk(items);

  return (blockIdx: number) => {
    if (flat.length === 0 || blocksCount === 0) return 'Текст книги';
    let current = flat[0].title;
    for (const sec of flat) {
      if (sec.blockIndex <= blockIdx) {
        current = sec.title;
      } else {
        break;
      }
    }
    return current;
  };
}

export const BookSearchModal: React.FC<BookSearchModalProps> = ({
  blocks,
  toc,
  onJumpToResult,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useFocusTrap(modalRef, true);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const resolveSection = useMemo(
    () => buildSectionTitleMap(toc, blocks.length),
    [toc, blocks.length]
  );

  const results = useMemo<SearchHit[]>(() => {
    const q = stripSoftHyphens(query).trim().toLowerCase();
    if (q.length < 2) return [];

    const hits: SearchHit[] = [];
    const maxHits = 120;

    for (let i = 0; i < blocks.length; i++) {
      const raw = stripSoftHyphens(blocks[i].plainText || '');
      if (!raw) continue;
      const lower = raw.toLowerCase();
      let pos = lower.indexOf(q);

      while (pos !== -1) {
        const start = Math.max(0, pos - 52);
        const end = Math.min(raw.length, pos + q.length + 64);
        const before = (start > 0 ? '…' : '') + raw.slice(start, pos);
        const match = raw.slice(pos, pos + q.length);
        const after = raw.slice(pos + q.length, end) + (end < raw.length ? '…' : '');

        hits.push({
          blockIndex: blocks[i].index,
          sectionTitle: resolveSection(blocks[i].index),
          before,
          match,
          after,
        });

        if (hits.length >= maxHits) return hits;
        pos = lower.indexOf(q, pos + q.length);
      }
    }

    return hits;
  }, [query, blocks, resolveSection]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-14 sm:pt-20"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="Поиск по тексту книги"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-paper-borderStrong bg-paper-elevated shadow-floating"
      >
        <div className="flex items-center gap-3 border-b border-paper-border px-4 py-3.5 sm:px-5">
          <Search className="h-4 w-4 shrink-0 text-paper-accent" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length > 0) {
                onJumpToResult(results[0].blockIndex);
                onClose();
              }
            }}
            placeholder="Найти слово или фразу в книге…"
            aria-label="Поисковый запрос по книге"
            className="min-w-0 flex-1 bg-transparent text-sm text-paper-text placeholder:text-paper-muted focus:outline-none"
          />
          {query && (
            <span className="shrink-0 text-xs tabular-nums text-paper-muted">
              {results.length >= 120 ? '120+' : results.length}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть поиск"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {query.trim().length < 2 ? (
            <p className="py-10 text-center text-xs text-paper-muted">
              Введите минимум 2 символа для поиска по всем главам книги
            </p>
          ) : results.length === 0 ? (
            <p className="py-10 text-center text-sm text-paper-muted">
              По запросу «{query.trim()}» совпадений в тексте не найдено
            </p>
          ) : (
            <ul className="space-y-2">
              {results.map((hit, idx) => (
                <li key={`${hit.blockIndex}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToResult(hit.blockIndex);
                      onClose();
                    }}
                    className="w-full rounded-2xl border border-paper-border bg-paper-panel/60 p-3.5 text-left transition-colors hover:border-paper-accent/50 hover:bg-paper-panel"
                  >
                    <div className="mb-1 text-[11px] font-medium text-paper-accent">
                      {hit.sectionTitle}
                    </div>
                    <p className="font-literata text-sm leading-relaxed text-paper-text">
                      {hit.before}
                      <mark className="rounded-sm bg-paper-accentSoft px-0 font-semibold text-paper-text">
                        {hit.match}
                      </mark>
                      {hit.after}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
