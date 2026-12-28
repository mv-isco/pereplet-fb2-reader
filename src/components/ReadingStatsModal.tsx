import React, { useEffect, useMemo, useRef } from 'react';
import { BookCheck, Clock, Flame, X } from 'lucide-react';
import { BookMeta } from '../types/book';
import { getReadingDiarySummary } from '../lib/readingStats';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ReadingStatsModalProps {
  books: BookMeta[];
  onClose: () => void;
}

export const ReadingStatsModal: React.FC<ReadingStatsModalProps> = ({ books, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const summary = useMemo(() => getReadingDiarySummary(), []);
  const finishedCount = useMemo(
    () => books.filter((b) => (b.progress || 0) >= 0.99).length,
    [books]
  );
  const maxDayMinutes = useMemo(
    () => Math.max(15, ...summary.last7Days.map((d) => d.minutes)),
    [summary.last7Days]
  );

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
        aria-labelledby="reading-diary-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-paper-borderStrong bg-paper-elevated p-6 shadow-floating"
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2
              id="reading-diary-title"
              className="font-literata text-xl font-semibold text-paper-text"
            >
              Дневник чтения
            </h2>
            <p className="mt-0.5 text-xs text-paper-muted">
              Тихий учёт времени наедине с книгой
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть дневник чтения"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Ключевые показатели */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-paper-panel/75 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-paper-muted">
              <Clock className="h-3.5 w-3.5 text-paper-accent" />
              <span>Сегодня</span>
            </div>
            <p className="mt-1.5 font-literata text-xl font-semibold tabular-nums text-paper-text">
              {summary.todayMinutes} <span className="text-xs font-normal">мин</span>
            </p>
          </div>

          <div className="rounded-2xl bg-paper-panel/75 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-paper-muted">
              <Flame className="h-3.5 w-3.5 text-paper-accent" />
              <span>Подряд</span>
            </div>
            <p className="mt-1.5 font-literata text-xl font-semibold tabular-nums text-paper-text">
              {summary.streakDays} <span className="text-xs font-normal">дн.</span>
            </p>
          </div>

          <div className="rounded-2xl bg-paper-panel/75 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-paper-muted">
              <BookCheck className="h-3.5 w-3.5 text-paper-accent" />
              <span>Дочитано</span>
            </div>
            <p className="mt-1.5 font-literata text-xl font-semibold tabular-nums text-paper-text">
              {finishedCount}
            </p>
          </div>
        </div>

        {/* Последние 7 дней */}
        <div className="mt-6 rounded-2xl border border-paper-border bg-paper-panel/50 p-4">
          <div className="mb-3 flex items-center justify-between text-xs text-paper-muted">
            <span>Последние 7 дней</span>
            <span className="tabular-nums font-medium text-paper-text">
              {summary.weekMinutes} мин за неделю
            </span>
          </div>

          <div className="flex h-28 items-end justify-between gap-2 pt-2">
            {summary.last7Days.map((day) => {
              const heightPct =
                day.minutes === 0 ? 6 : Math.max(14, Math.round((day.minutes / maxDayMinutes) * 100));
              return (
                <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[10px] tabular-nums text-paper-muted">
                    {day.minutes > 0 ? day.minutes : ''}
                  </span>
                  <div className="flex h-16 w-full items-end justify-center">
                    <div
                      className={`w-full max-w-[1.5rem] rounded-t-md transition-all ${
                        day.minutes > 0 ? 'bg-paper-accent' : 'bg-paper-borderStrong'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] capitalize text-paper-muted">{day.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
