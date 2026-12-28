import React, { useEffect, useRef, useState } from 'react';
import {
  AlignJustify,
  AlignLeft,
  BookOpen,
  Flame,
  Minus,
  Plus,
  ScrollText,
  X,
} from 'lucide-react';
import { ReaderSettings } from '../types/book';
import { READER_FONTS, THEMES } from '../lib/themes';
import { useFocusTrap } from '../lib/useFocusTrap';
import { ToggleSwitch } from './ToggleSwitch';

interface ReaderSettingsPopoverProps {
  settings: ReaderSettings;
  onUpdate: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

type SettingsTab = 'appearance' | 'layout';

export const ReaderSettingsPopover: React.FC<ReaderSettingsPopoverProps> = ({
  settings,
  onUpdate,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<SettingsTab>('appearance');

  useFocusTrap(panelRef, true);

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

  const softFonts = READER_FONTS.filter((f) => f.category === 'soft');
  const serifFonts = READER_FONTS.filter((f) => f.category === 'serif');

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label="Настройки чтения"
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-x-0 bottom-0 z-50 max-h-[58vh] overflow-y-auto rounded-t-3xl border-t border-paper-borderStrong bg-paper-elevated p-4 pb-6 shadow-floating sm:inset-x-auto sm:bottom-auto sm:right-6 sm:top-16 sm:max-h-[calc(100vh-5.5rem)] sm:w-[24rem] sm:rounded-3xl sm:border sm:p-5"
    >
      {/* Всегда видимый переключатель «Свиток / Страницы» на самом видном месте сверху */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Режим чтения"
          className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-paper-panel p-1"
        >
          <button
            type="button"
            aria-pressed={settings.readingMode === 'scroll'}
            onClick={() => onUpdate({ readingMode: 'scroll' })}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all ${
              settings.readingMode === 'scroll'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>Свиток</span>
          </button>
          <button
            type="button"
            aria-pressed={settings.readingMode === 'paged'}
            onClick={() => onUpdate({ readingMode: 'paged' })}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all ${
              settings.readingMode === 'paged'
                ? 'bg-paper-elevated text-paper-accent shadow-warm'
                : 'text-paper-muted hover:text-paper-text'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Страницы</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть настройки"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Вкладки разделов */}
      <div
        role="tablist"
        aria-label="Разделы настроек"
        className="mb-4 grid grid-cols-2 gap-1 border-b border-paper-border pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'appearance'}
          onClick={() => setTab('appearance')}
          className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors ${
            tab === 'appearance'
              ? 'bg-paper-accentSoft text-paper-accent'
              : 'text-paper-muted hover:bg-paper-panel hover:text-paper-text'
          }`}
        >
          Свет и шрифт
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'layout'}
          onClick={() => setTab('layout')}
          className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors ${
            tab === 'layout'
              ? 'bg-paper-accentSoft text-paper-accent'
              : 'text-paper-muted hover:bg-paper-panel hover:text-paper-text'
          }`}
        >
          Вёрстка и фокус
        </button>
      </div>

      {tab === 'appearance' ? (
        <div className="space-y-4">
          {/* 1. Освещение и бумага */}
          <div>
            <div className="grid grid-cols-2 gap-2">
              {THEMES.map((t) => {
                const active = settings.theme === t.id && !settings.autoNightTheme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdate({ theme: t.id, autoNightTheme: false })}
                    className={`flex min-h-[40px] items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all ${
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
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: t.accent }}
                    />
                    <span className="leading-tight">{t.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Тёплый янтарный фильтр и авто-ночь */}
            <div className="mt-3 rounded-2xl bg-paper-panel/60 px-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-paper-text">
                  <Flame className="h-3.5 w-3.5 text-paper-accent" />
                  <span>Тёплый свет лампы</span>
                </span>
                <span className="tabular-nums text-paper-muted">{settings.warmthLevel}%</span>
              </div>
              <input
                type="range"
                aria-label="Тёплый вечерний фильтр"
                min={0}
                max={60}
                step={5}
                value={settings.warmthLevel}
                onChange={(e) => onUpdate({ warmthLevel: Number(e.target.value) })}
                className="book-slider mt-2 w-full"
              />
              <div className="mt-1">
                <ToggleSwitch
                  label="Авто-тема по времени суток"
                  description="Днём светлая бумага, после 21:00 — вечерняя"
                  checked={settings.autoNightTheme}
                  onChange={(val) => onUpdate({ autoNightTheme: val })}
                />
              </div>
            </div>
          </div>

          {/* 2. Размер шрифта */}
          <div className="flex items-center justify-between rounded-2xl bg-paper-panel/70 px-3.5 py-2">
            <span className="text-xs font-medium text-paper-text">Кегль текста</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={settings.fontSize <= 14}
                onClick={() => onUpdate({ fontSize: Math.max(14, settings.fontSize - 1) })}
                aria-label="Уменьшить шрифт"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-elevated text-paper-text hover:bg-paper-hover disabled:opacity-40"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-12 text-center text-xs font-semibold tabular-nums">
                {settings.fontSize} px
              </span>
              <button
                type="button"
                disabled={settings.fontSize >= 30}
                onClick={() => onUpdate({ fontSize: Math.min(30, settings.fontSize + 1) })}
                aria-label="Увеличить шрифт"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-elevated text-paper-text hover:bg-paper-hover disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* 3. Гарнитуры */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-paper-muted">
              Мягкие гарнитуры
            </span>
            <div className="mb-3 grid grid-cols-2 gap-1.5">
              {softFonts.map((f) => {
                const active = settings.fontFamily === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdate({ fontFamily: f.id })}
                    style={{ fontFamily: f.cssFamily }}
                    className={`flex min-h-[38px] items-center justify-between rounded-xl border px-3 py-1.5 text-left text-[13px] transition-colors ${
                      active
                        ? 'border-paper-accent bg-paper-accentSoft font-semibold text-paper-text'
                        : 'border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover'
                    }`}
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="ml-1.5 text-xs text-paper-muted">Аа</span>
                  </button>
                );
              })}
            </div>

            <span className="mb-1.5 block text-xs font-medium text-paper-muted">
              Книжные антиквы
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {serifFonts.map((f) => {
                const active = settings.fontFamily === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdate({ fontFamily: f.id })}
                    style={{ fontFamily: f.cssFamily }}
                    className={`flex min-h-[38px] items-center justify-between rounded-xl border px-3 py-1.5 text-left text-[13px] transition-colors ${
                      active
                        ? 'border-paper-accent bg-paper-accentSoft font-semibold text-paper-text'
                        : 'border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover'
                    }`}
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="ml-1.5 text-xs text-paper-muted">Аа</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Опции разворота для режима «Страницы» */}
          {settings.readingMode === 'paged' && (
            <div className="rounded-2xl bg-paper-panel/60 px-2 py-1">
              <div className="hidden sm:block">
                <ToggleSwitch
                  label="Книжный разворот (2 страницы)"
                  checked={settings.twoPageSpread}
                  onChange={(val) => onUpdate({ twoPageSpread: val })}
                />
              </div>
              <ToggleSwitch
                label="Начинать главы с новой страницы"
                checked={settings.chapterPageBreak}
                onChange={(val) => onUpdate({ chapterPageBreak: val })}
              />
            </div>
          )}

          {/* Интерлиньяж и ширина колонки */}
          <div className="space-y-2.5">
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
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-14 text-center text-xs font-medium tabular-nums">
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
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="hidden items-center justify-between sm:flex">
              <span className="text-xs font-medium text-paper-muted">Ширина полосы набора</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={settings.columnWidth <= 520}
                  onClick={() =>
                    onUpdate({ columnWidth: Math.max(520, settings.columnWidth - 40) })
                  }
                  aria-label="Сузить колонку"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-14 text-center text-xs font-medium tabular-nums">
                  {settings.columnWidth} px
                </span>
                <button
                  type="button"
                  disabled={settings.columnWidth >= 920}
                  onClick={() =>
                    onUpdate({ columnWidth: Math.min(920, settings.columnWidth + 40) })
                  }
                  aria-label="Расширить колонку"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-paper-border bg-paper-panel text-paper-text hover:bg-paper-hover disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Выключка */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-paper-muted">Выключка строк</span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-paper-panel p-1">
              <button
                type="button"
                onClick={() => onUpdate({ textAlign: 'justify' })}
                className={`flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all ${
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
                className={`flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-xs font-medium transition-all ${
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

          {/* Тумблеры типографики и режима концентрации */}
          <div className="border-t border-paper-border pt-2">
            <ToggleSwitch
              label="Линейка чтения (режим фокуса)"
              description="Мягко приглушает соседние абзацы"
              checked={settings.focusMode}
              onChange={(val) => onUpdate({ focusMode: val })}
            />
            <ToggleSwitch
              label="Книжные переносы слов"
              checked={settings.hyphens}
              onChange={(val) => onUpdate({ hyphens: val })}
            />
            <ToggleSwitch
              label="Буквица в начале глав"
              checked={settings.dropCap}
              onChange={(val) => onUpdate({ dropCap: val })}
            />
            {settings.readingMode === 'scroll' && (
              <ToggleSwitch
                label="Бумажные страницы на полях"
                checked={settings.paperPageMarkers}
                onChange={(val) => onUpdate({ paperPageMarkers: val })}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
