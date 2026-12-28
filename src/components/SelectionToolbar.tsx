import React, { useLayoutEffect, useRef, useState } from 'react';
import { BookA, Check, Copy, ImageDown, MessageSquarePlus, X } from 'lucide-react';
import { HighlightColor } from '../types/book';

interface SelectionToolbarProps {
  selectedText: string;
  rect: DOMRect;
  onSaveHighlight: (color: HighlightColor, note?: string) => void;
  onLookupWord: () => void;
  onCopyQuote: () => void;
  onDownloadCard: () => void;
  onDismiss: () => void;
}

const MARKERS: { id: HighlightColor; label: string; bg: string; ring: string }[] = [
  {
    id: 'amber',
    label: 'Тёплая охра',
    bg: '#D49A44',
    ring: 'rgba(212, 154, 68, 0.45)',
  },
  {
    id: 'sage',
    label: 'Шалфейный маркер',
    bg: '#72946C',
    ring: 'rgba(114, 148, 108, 0.45)',
  },
  {
    id: 'terracotta',
    label: 'Терракотовый маркер',
    bg: 'var(--accent)',
    ring: 'var(--accent-soft)',
  },
];

export const SelectionToolbar: React.FC<SelectionToolbarProps> = ({
  rect,
  onSaveHighlight,
  onLookupWord,
  onCopyQuote,
  onDownloadCard,
  onDismiss,
}) => {
  const barRef = useRef<HTMLDivElement>(null);
  const [addingNote, setAddingNote] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteColor, setNoteColor] = useState<HighlightColor>('amber');
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: Math.max(12, rect.top - 56),
    left: Math.max(12, rect.left),
  });

  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const margin = 12;
    const centerX = rect.left + rect.width / 2;
    let left = centerX - box.width / 2;
    left = Math.max(margin, Math.min(window.innerWidth - box.width - margin, left));

    let top = rect.top - box.height - 10;
    if (top < 64) {
      top = Math.min(window.innerHeight - box.height - margin, rect.bottom + 10);
    }
    setPos({ top, left });
  }, [rect, addingNote]);

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Действия с выделенной цитатой"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
      className="fixed z-[65] rounded-2xl border border-paper-borderStrong bg-paper-elevated p-2 shadow-floating"
    >
      {!addingNote ? (
        <div className="flex items-center gap-1">
          {/* 3 маркера */}
          <div className="flex items-center gap-1.5 border-r border-paper-border pr-2 pl-1">
            {MARKERS.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.label}
                aria-label={m.label}
                onClick={() => onSaveHighlight(m.id)}
                className="flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-110"
              >
                <span
                  className="h-5 w-5 rounded-full"
                  style={{
                    backgroundColor: m.bg,
                    boxShadow: `0 0 0 2px ${m.ring}`,
                  }}
                />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              onLookupWord();
            }}
            title="Толковый словарь и перевод"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            <BookA className="h-3.5 w-3.5 text-paper-accent" />
            <span className="hidden sm:inline">Словарь</span>
          </button>

          <button
            type="button"
            onClick={() => setAddingNote(true)}
            title="Добавить заметку к цитате"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-paper-accent" />
            <span className="hidden sm:inline">Заметка</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCopyQuote();
              setCopied(true);
              setTimeout(() => onDismiss(), 650);
            }}
            title="Скопировать цитату с автором"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-paper-accent" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-paper-muted" />
            )}
            <span className="hidden sm:inline">{copied ? 'Скопировано' : 'Цитата'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onDownloadCard();
              onDismiss();
            }}
            title="Скачать PNG-открытку с цитатой"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            <ImageDown className="h-3.5 w-3.5 text-paper-muted" />
            <span className="hidden sm:inline">Открытка</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Скрыть меню выделения"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="w-72 p-1.5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {MARKERS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-label={m.label}
                  onClick={() => setNoteColor(m.id)}
                  className={`h-5 w-5 rounded-full transition-transform ${
                    noteColor === m.id ? 'scale-110 ring-2 ring-paper-text' : 'opacity-70'
                  }`}
                  style={{ backgroundColor: m.bg }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAddingNote(false)}
              aria-label="Закрыть ввод заметки"
              className="rounded-lg p-1 text-paper-muted hover:text-paper-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            rows={2}
            autoFocus
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Ваша заметка на полях…"
            className="w-full resize-none rounded-xl border border-paper-border bg-paper-panel p-2.5 text-xs text-paper-text placeholder:text-paper-muted focus:border-paper-accent focus:outline-none"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => onSaveHighlight(noteColor, noteText)}
              className="rounded-xl bg-paper-accent px-3.5 py-1.5 text-xs font-medium text-paper-accentText"
            >
              Сохранить в конспект
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
