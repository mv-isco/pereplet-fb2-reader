import React, { useEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ImageLightboxProps {
  src: string;
  caption?: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ src, caption, onClose }) => {
  const [zoomed, setZoomed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useFocusTrap(ref, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={caption || 'Просмотр иллюстрации'}
      onClick={onClose}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center p-4 backdrop-blur-md"
      style={{ backgroundColor: 'rgba(16, 13, 11, 0.84)' }}
    >
      <div
        className="fixed right-4 top-4 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          aria-label={zoomed ? 'Уменьшить масштаб' : 'Увеличить масштаб'}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper-elevated text-paper-text shadow-warm transition-colors hover:bg-paper-hover"
        >
          {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть иллюстрацию"
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper-elevated text-paper-text shadow-warm transition-colors hover:bg-paper-hover"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        onClick={(e) => {
          e.stopPropagation();
          setZoomed((z) => !z);
        }}
        className="max-h-[82vh] max-w-[92vw] overflow-auto rounded-2xl p-2"
      >
        <img
          src={src}
          alt={caption || 'Иллюстрация книги'}
          className={`mx-auto rounded-lg object-contain transition-transform duration-200 ${
            zoomed ? 'scale-150 cursor-zoom-out' : 'max-h-[78vh] cursor-zoom-in'
          }`}
        />
      </div>

      {caption && (
        <p className="mt-3 max-w-xl text-center font-literata text-sm text-[#DDD3C5]">
          {caption}
        </p>
      )}
    </div>
  );
};
