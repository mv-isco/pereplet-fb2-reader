import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface HotkeysModalProps {
  onClose: () => void;
}

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: '← / → или Пробел', action: 'Листать страницы вперёд и назад' },
  { keys: '↑ / ↓ / PgUp / PgDn', action: 'Плавная прокрутка в режиме свитка' },
  { keys: 'Ctrl + F или /', action: 'Поиск слова или фразы по книге' },
  { keys: 'T', action: 'Открыть оглавление и конспект' },
  { keys: 'B', action: 'Поставить или снять закладку' },
  { keys: 'F', action: 'Полноэкранный режим чтения' },
  { keys: 'Esc', action: 'Закрыть открытое окно или сноску' },
];

export const HotkeysModal: React.FC<HotkeysModalProps> = ({ onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hotkeys-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-paper-borderStrong bg-paper-elevated p-6 shadow-floating"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="hotkeys-title" className="font-literata text-lg font-semibold text-paper-text">
            Клавиши быстрого управления
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть подсказку"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="divide-y divide-paper-border text-sm">
          {SHORTCUTS.map((item) => (
            <li key={item.keys} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-paper-muted">{item.action}</span>
              <kbd className="shrink-0 rounded-lg border border-paper-borderStrong bg-paper-panel px-2.5 py-1 text-xs font-medium text-paper-text">
                {item.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
