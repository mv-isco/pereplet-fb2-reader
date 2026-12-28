import React, { useEffect, useRef, useState } from 'react';
import { BookA, ExternalLink, X } from 'lucide-react';
import { stripSoftHyphens } from '../lib/ruHyphenator';
import { useFocusTrap } from '../lib/useFocusTrap';
import { DictionaryEntry, lookupWordDefinition } from '../lib/wordDictionary';

interface WordLookupModalProps {
  term: string;
  onClose: () => void;
}

export const WordLookupModal: React.FC<WordLookupModalProps> = ({ term, onClose }) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const cleanTerm = stripSoftHyphens(term).trim();
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusTrap(modalRef, true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    lookupWordDefinition(cleanTerm)
      .then((res) => {
        if (active) setEntry(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [cleanTerm, onClose]);

  const wiktionaryUrl = `https://ru.wiktionary.org/wiki/${encodeURIComponent(
    cleanTerm.toLowerCase()
  )}`;
  const translateUrl = `https://translate.google.com/?sl=auto&tl=ru&text=${encodeURIComponent(
    cleanTerm
  )}&op=translate`;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-lookup-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-paper-borderStrong bg-paper-elevated p-6 shadow-floating"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-paper-accent">
            <BookA className="h-4 w-4 shrink-0" />
            <span className="text-xs font-medium">
              {entry?.source === 'offline'
                ? 'Книжный офлайн-словарь'
                : entry?.source === 'wikipedia'
                  ? 'Энциклопедическая справка'
                  : 'Справка и перевод'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть словарь"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="word-lookup-title"
          className="font-literata text-xl font-semibold capitalize text-paper-text"
        >
          {entry?.word || cleanTerm}
        </h2>

        <div className="mt-3 rounded-2xl bg-paper-panel/70 p-4">
          {loading ? (
            <p className="text-sm text-paper-muted">Ищем значение…</p>
          ) : entry ? (
            <p className="font-literata text-sm leading-relaxed text-paper-text">
              {entry.definition}
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-paper-muted">
              Во встроенном офлайн-словаре редких слов точной статьи для «{cleanTerm}» нет. Вы
              можете открыть толкование в Викисловаре или перевод фразы в один клик.
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <a
            href={wiktionaryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-paper-borderStrong bg-paper-panel px-3.5 py-1.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            <span>Викисловарь</span>
            <ExternalLink className="h-3 w-3 text-paper-muted" />
          </a>
          <a
            href={translateUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-paper-borderStrong bg-paper-panel px-3.5 py-1.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
          >
            <span>Перевести на русский</span>
            <ExternalLink className="h-3 w-3 text-paper-muted" />
          </a>
        </div>
      </div>
    </div>
  );
};
