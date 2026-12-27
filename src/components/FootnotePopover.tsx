import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { FootnoteItem } from '../types/book';
import { InlineRenderer } from './BookBlocksRenderer';

interface FootnotePopoverProps {
  footnote: FootnoteItem;
  anchorRect: DOMRect;
  binaries: Record<string, string>;
  fontFamilyCss: string;
  onClose: () => void;
}

export const FootnotePopover: React.FC<FootnotePopoverProps> = ({
  footnote,
  anchorRect,
  binaries,
  fontFamilyCss,
  onClose,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    arrowLeft: number;
    placeBelow: boolean;
  }>({
    top: Math.max(16, anchorRect.top - 140),
    left: Math.max(16, anchorRect.left - 120),
    arrowLeft: 140,
    placeBelow: false,
  });

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 16;

    const anchorCenterX = anchorRect.left + anchorRect.width / 2;
    let left = anchorCenterX - rect.width / 2;
    left = Math.max(margin, Math.min(vw - rect.width - margin, left));

    const arrowLeft = Math.max(20, Math.min(rect.width - 20, anchorCenterX - left));

    let top = anchorRect.top - rect.height - 12;
    let placeBelow = false;
    if (top < margin) {
      top = Math.min(vh - rect.height - margin, anchorRect.bottom + 12);
      placeBelow = true;
    }

    setCoords({ top, left, arrowLeft, placeBelow });
  }, [anchorRect, footnote]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (cardRef.current?.contains(target)) return;
      if (target.closest('[data-footnote-trigger="true"]')) return;
      onClose();
    };

    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [onClose]);

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={`Примечание ${footnote.title}`}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-paper-borderStrong bg-paper-elevated p-4 shadow-floating transition-opacity duration-150 sm:p-5"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
      }}
    >
      {/* Указатель к сноске */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute h-3 w-3 rotate-45 border-paper-borderStrong bg-paper-elevated ${
          coords.placeBelow
            ? '-top-1.5 border-l border-t'
            : '-bottom-1.5 border-b border-r'
        }`}
        style={{ left: `${coords.arrowLeft - 6}px` }}
      />

      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-paper-border pb-2">
        <span className="font-sans text-xs font-semibold text-paper-accent">
          Примечание {footnote.title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть сноску"
          className="rounded-lg p-1 text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        className="max-h-56 overflow-y-auto pr-1 text-[15px] leading-relaxed text-paper-text"
        style={{ fontFamily: fontFamilyCss }}
      >
        {footnote.paragraphs.map((para, idx) => (
          <p key={idx} className="mb-2 last:mb-0">
            <InlineRenderer
              nodes={para}
              binaries={binaries}
              onOpenFootnote={() => {}}
            />
          </p>
        ))}
      </div>
    </div>
  );
};
