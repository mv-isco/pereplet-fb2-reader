import React, { useEffect, useRef } from 'react';
import {
  AlignJustify,
  AlignLeft,
  BookOpen,
  Columns2,
  Minus,
  Plus,
  ScrollText,
  X,
} from 'lucide-react';
import { ReaderSettings } from '../types/book';
import { READER_FONTS, THEMES } from '../lib/themes';

interface ReaderSettingsPopoverProps {
  settings: ReaderSettings;
  onUpdate: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

export const ReaderSettingsPopover: React.FC<ReaderSettingsPopoverProps> = ({
  settings,
  onUpdate,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('[data-settings-trigger="true"]')) return;
      onClose();
    };

    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Настройки чтения"
      onClick={(e) => e.stopPropagation()}
      className="fixed right-4 top-16 z-50 max-h-[calc(100vh-5.5rem)] w-[min(23.5rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-paper-borderStrong bg-paper-elevated p-5 shadow-floating sm:right-6"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-literata text-base font-semibold text-paper-text">
          Настройки чтения
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть настройки"
          className="rounded-lg p-1.5 text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 1. Цветовая тема */}
      <div className="mb-5">
        <span className="mb-2 block text-xs font-medium text-paper-muted">Освещение и бумага</span>
        <div className="grid grid-cols-2 gap-2">
          {THEMES.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdate({ theme: t.id })}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-all ${
                  active
                    ? 'ring-2 ring-paper-accent shadow-warm'
                    : 'opacity-90 hover:opacity-100'
                }`}
                style={{
                  backgroundColor: t.bg,
                  color: t.text,
                  boxShadow: active
                    ? undefined
                    : 'inset 0 0 0 1px rgba(125, 105, 85, 0.24)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 rounded-full"
                  style={{ backgroundColor: t.accent }}
                />
                <span className="truncate">{t.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Режим чтения */}
      <div className="mb-5">
        <span className="mb-2 block text-xs font-medium text-paper-muted">Режим чтения</span>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-paper-panel p-1">
          <button
            type="button"
            onClick={() => onUpdate({ readingMode: 'scroll' })}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              settings.readingMode === 'scroll'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>Прокрутка</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ readingMode: 'paged' })}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              settings.readingMode === 'paged'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Страницы</span>
          </button>
        </div>

        {settings.readingMode === 'paged' && (
          <label className="mt-2.5 flex cursor-pointer items-center justify-between rounded-xl bg-paper-panel/70 px-3.5 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-paper-text">
              <Columns2 className="h-3.5 w-3.5 text-paper-accent" />
              <span>Разворот из 2 страниц на широком экране</span>
            </span>
            <input
              type="checkbox"
              checked={settings.twoPageSpread}
              onChange={(e) => onUpdate({ twoPageSpread: e.target.checked })}
              className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
            />
          </label>
        )}
      </div>

      {/* 3. Гарнитура */}
      <div className="mb-5">
        <span className="mb-2 block text-xs font-medium text-paper-muted">
          Мягкие шрифты (без острых углов)
        </span>
        <div className="mb-3.5 grid grid-cols-2 gap-2">
          {READER_FONTS.filter((f) => f.category === 'soft').map((f) => {
            const active = settings.fontFamily === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdate({ fontFamily: f.id })}
                style={{ fontFamily: f.cssFamily }}
                className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-paper-accent bg-paper-accentSoft text-paper-text'
                    : 'border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover'
                }`}
              >
                <div className={`text-sm leading-tight ${active ? 'font-semibold' : 'font-medium'}`}>
                  {f.name}
                </div>
                <div className="mt-0.5 text-[11px] leading-tight text-paper-muted">
                  {f.hint}
                </div>
              </button>
            );
          })}
        </div>

        <span className="mb-2 block text-xs font-medium text-paper-muted">
          Классические книжные (с засечками)
        </span>
        <div className="grid grid-cols-2 gap-2">
          {READER_FONTS.filter((f) => f.category === 'serif').map((f) => {
            const active = settings.fontFamily === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdate({ fontFamily: f.id })}
                style={{ fontFamily: f.cssFamily }}
                className={`rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                  active
                    ? 'border-paper-accent bg-paper-accentSoft font-semibold text-paper-text'
                    : 'border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover'
                }`}
              >
                {f.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Размер шрифта, интерлиньяж, ширина колонки */}
      <div className="mb-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-paper-muted">Размер шрифта</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={settings.fontSize <= 14}
              onClick={() => onUpdate({ fontSize: Math.max(14, settings.fontSize - 1) })}
              aria-label="Уменьшить шрифт"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-12 text-center text-xs font-medium tabular-nums">
              {settings.fontSize} px
            </span>
            <button
              type="button"
              disabled={settings.fontSize >= 30}
              onClick={() => onUpdate({ fontSize: Math.min(30, settings.fontSize + 1) })}
              aria-label="Увеличить шрифт"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-paper-muted">Межстрочный интервал</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={settings.lineHeight <= 1.35}
              onClick={() =>
                onUpdate({
                  lineHeight: Number(Math.max(1.35, settings.lineHeight - 0.08).toFixed(2)),
                })
              }
              aria-label="Уменьшить интервал"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-12 text-center text-xs font-medium tabular-nums">
              {settings.lineHeight.toFixed(2)}
            </span>
            <button
              type="button"
              disabled={settings.lineHeight >= 2.15}
              onClick={() =>
                onUpdate({
                  lineHeight: Number(Math.min(2.15, settings.lineHeight + 0.08).toFixed(2)),
                })
              }
              aria-label="Увеличить интервал"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-paper-muted">Ширина колонки</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={settings.columnWidth <= 520}
              onClick={() =>
                onUpdate({ columnWidth: Math.max(520, settings.columnWidth - 40) })
              }
              aria-label="Сузить колонку"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-12 text-center text-xs font-medium tabular-nums">
              {settings.columnWidth}
            </span>
            <button
              type="button"
              disabled={settings.columnWidth >= 920}
              onClick={() =>
                onUpdate({ columnWidth: Math.min(920, settings.columnWidth + 40) })
              }
              aria-label="Расширить колонку"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 5. Выравнивание */}
      <div className="mb-5">
        <span className="mb-2 block text-xs font-medium text-paper-muted">Выключка текста</span>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-paper-panel p-1">
          <button
            type="button"
            onClick={() => onUpdate({ textAlign: 'justify' })}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              settings.textAlign === 'justify'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <AlignJustify className="h-3.5 w-3.5" />
            <span>По ширине</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ textAlign: 'left' })}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              settings.textAlign === 'left'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <AlignLeft className="h-3.5 w-3.5" />
            <span>По левому краю</span>
          </button>
        </div>
      </div>

      {/* 6. Типографские детали */}
      <div className="space-y-2 border-t border-paper-border pt-4">
        <label className="flex cursor-pointer items-center justify-between rounded-xl px-2 py-1.5 text-xs hover:bg-paper-panel/60">
          <span className="text-paper-text">Книжные переносы слов</span>
          <input
            type="checkbox"
            checked={settings.hyphens}
            onChange={(e) => onUpdate({ hyphens: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
          />
        </label>
        <label className="flex cursor-pointer items-center justify-between rounded-xl px-2 py-1.5 text-xs hover:bg-paper-panel/60">
          <span className="text-paper-text">Буквица в начале глав</span>
          <input
            type="checkbox"
            checked={settings.dropCap}
            onChange={(e) => onUpdate({ dropCap: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
};
