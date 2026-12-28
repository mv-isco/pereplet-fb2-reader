const STATS_STORAGE_KEY = 'pereplet_reading_diary_v1';

export interface DailyReadingRecord {
  date: string; // YYYY-MM-DD
  seconds: number;
}

export interface ReadingDiarySummary {
  todayMinutes: number;
  weekMinutes: number;
  totalMinutes: number;
  streakDays: number;
  last7Days: { date: string; label: string; minutes: number }[];
}

function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function loadRawDiary(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

export function recordReadingSeconds(deltaSeconds: number): void {
  if (deltaSeconds <= 0 || deltaSeconds > 300) return;
  try {
    const data = loadRawDiary();
    const today = formatLocalDate(new Date());
    data[today] = (data[today] || 0) + deltaSeconds;
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // noop
  }
}

export function getReadingDiarySummary(): ReadingDiarySummary {
  const data = loadRawDiary();
  const now = new Date();
  const todayKey = formatLocalDate(now);
  const todayMinutes = Math.round((data[todayKey] || 0) / 60);

  let totalSeconds = 0;
  for (const sec of Object.values(data)) {
    totalSeconds += sec;
  }

  const weekdayFormatter = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
  const last7Days: { date: string; label: string; minutes: number }[] = [];
  let weekSeconds = 0;

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    const key = formatLocalDate(d);
    const sec = data[key] || 0;
    weekSeconds += sec;
    last7Days.push({
      date: key,
      label: weekdayFormatter.format(d),
      minutes: Math.round(sec / 60),
    });
  }

  // Серия дней подряд (начиная с сегодня или со вчера, если сегодня только открыли)
  let streakDays = 0;
  const cursor = new Date(now);
  if ((data[formatLocalDate(cursor)] || 0) < 30) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while ((data[formatLocalDate(cursor)] || 0) >= 30) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    todayMinutes,
    weekMinutes: Math.round(weekSeconds / 60),
    totalMinutes: Math.round(totalSeconds / 60),
    streakDays,
    last7Days,
  };
}
