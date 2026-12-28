import { stripSoftHyphens } from './ruHyphenator';

const ROMAN_CHAPTER_MAP: Record<string, string> = {
  I: 'первая',
  II: 'вторая',
  III: 'третья',
  IV: 'четвёртая',
  V: 'пятая',
  VI: 'шестая',
  VII: 'седьмая',
  VIII: 'восьмая',
  IX: 'девятая',
  X: 'десятая',
  XI: 'одиннадцатая',
  XII: 'двенадцатая',
  XIII: 'тринадцатая',
  XIV: 'четырнадцатая',
  XV: 'пятнадцатая',
  XVI: 'шестнадцатая',
  XVII: 'семнадцатая',
  XVIII: 'восемнадцатая',
  XIX: 'девятнадцатая',
  XX: 'двадцатая',
};

const ROMAN_CENTURY_MAP: Record<string, string> = {
  XV: 'пятнадцатого',
  XVI: 'шестнадцатого',
  XVII: 'семнадцатого',
  XVIII: 'восемнадцатого',
  XIX: 'девятнадцатого',
  XX: 'двадцатого',
  XXI: 'двадцать первого',
};

// Слова, где в старых русских текстах часто печатают «е» вместо «ё» и где нет омографической двусмысленности
const UNAMBIGUOUS_YO_MAP: Record<string, string> = {
  еще: 'ещё',
  Еще: 'Ещё',
  ее: 'её',
  Ее: 'Её',
  переплет: 'переплёт',
  переплете: 'переплёте',
  переплета: 'переплёта',
  переплетом: 'переплётом',
  теплый: 'тёплый',
  теплым: 'тёплым',
  теплого: 'тёплого',
  теплая: 'тёплая',
  теплой: 'тёплой',
  темный: 'тёмный',
  темной: 'тёмной',
  темном: 'тёмном',
  зеленый: 'зелёный',
  зеленую: 'зелёную',
  зеленой: 'зелёной',
  березовые: 'берёзовые',
  шелковой: 'шёлковой',
  топленого: 'топлёного',
  приглушенных: 'приглушённых',
  убежденно: 'убеждённо',
  пестрой: 'пёстрой',
  нашелся: 'нашёлся',
  идет: 'идёт',
  живет: 'живёт',
  ведет: 'ведёт',
  несет: 'несёт',
  поет: 'поёт',
  дает: 'даёт',
  ждет: 'ждёт',
};

/**
 * Готовит литературный русский текст абзаца к нейросетевой озвучке:
 * убирает маркеры сносок [1], расшифровывает римские цифры глав и веков,
 * восстанавливает однозначные «ё» и чистит типографский шум.
 */
export function normalizeRussianForSpeech(raw: string): string {
  let text = stripSoftHyphens(raw || '');

  // 1. Убираем ссылки на сноски вида [1], [12], [*] — диктор не должен читать скобки и номера сносок!
  text = text.replace(/\[\s*(?:\d+|\*+)\s*\]/g, '');

  // 2. Убираем декоративные разделители сцен (* * *, · · ·)
  text = text.replace(/^[·•*—–\-\s]+$/g, '');

  // 3. Расшифровываем «Глава I», «Глава II» и т.д. (без ASCII \b перед кириллицей)
  text = text.replace(
    /(^|[^а-яёА-ЯЁa-zA-Z])(Глава|Часть)\s+([IVX]{1,5})(?![а-яёА-ЯЁa-zA-Z])/gi,
    (_full, prefix: string, word: string, roman: string) => {
      const ord = ROMAN_CHAPTER_MAP[roman.toUpperCase()];
      return ord ? `${prefix}${word} ${ord}` : _full;
    }
  );

  // 4. Расшифровываем века («XIX века», «XIX — начала XX века»)
  text = text.replace(
    /\b(XV|XVI|XVII|XVIII|XIX|XX|XXI)(?=\s*(?:—|–|-|и|,|\s)\s*(?:начала\s+|конца\s+|середины\s+)?(?:XV|XVI|XVII|XVIII|XIX|XX|XXI)?\s*век)/g,
    (roman) => ROMAN_CENTURY_MAP[roman] ?? roman
  );
  text = text.replace(
    /\b(XV|XVI|XVII|XVIII|XIX|XX|XXI)\s+(век[аеуом]?|вв?\.)/g,
    (_full, roman: string, vek: string) => {
      const ord = ROMAN_CENTURY_MAP[roman];
      const expandedVek = vek.startsWith('в.') || vek.startsWith('вв') ? 'века' : vek;
      return ord ? `${ord} ${expandedVek}` : _full;
    }
  );

  // 5. Аккуратно нормализуем тире без добавления лишних запятых, ломающих интонацию
  text = text.replace(/\s+[—–]\s+/g, ' — ');
  text = text.replace(/^[-–—]\s*/, '— ');
  text = text.replace(/№\s*(\d+)/g, 'номер $1');

  // 6. Восстанавливаем частые однозначные слова с «ё» для браузерного VITS
  text = text.replace(/[А-ЯЁа-яё]+/g, (word) => UNAMBIGUOUS_YO_MAP[word] ?? word);

  // 7. Нормализуем пробелы
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Разбивает книжный абзац на цельные смысловые блоки:
 * - Для облачных нейросетей (Edge Neural / VoiceStudio) maxLen = 1100 (весь абзац читается единым живым дыханием без склеек).
 * - Для локальных диффузионных GPU-моделей (F5-TTS RTX) maxLen = 260 (оптимальное окно 15–22 сек для Flow-Matching).
 */
export function splitIntoSpeechSentences(normalizedText: string, maxLen = 1100): string[] {
  const clean = normalizedText.trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  // Разбиваем по концу предложений (. ! ? …), не разрывая инициалы вида «Н. П. Ильин»
  const rawSentences = clean
    .replace(/([.!?…]+)\s+(?=[А-ЯЁ«"—–])/g, '$1\n')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const sent of rawSentences) {
    // Не отрываем одиночный инициал типа «Н.» или «П.» в отдельный кусок
    const endsWithInitial = /(?:^|\s)[А-ЯЁ]\.$/.test(current);
    if (current && !endsWithInitial && current.length + 1 + sent.length > maxLen) {
      chunks.push(current);
      current = sent;
    } else {
      current = current ? `${current} ${sent}` : sent;
    }
  }
  if (current) {
    chunks.push(current);
  }

  // Если одно сверхдлинное предложение всё ещё > maxLen * 1.6, делим по точке с запятой или тире
  const finalChunks: string[] = [];
  for (const ch of chunks) {
    if (ch.length <= maxLen * 1.6) {
      finalChunks.push(ch);
    } else {
      const subParts = ch.split(/(?<=[;:])\s+/);
      let buf = '';
      for (const sp of subParts) {
        if (buf && buf.length + 1 + sp.length > maxLen) {
          finalChunks.push(buf);
          buf = sp;
        } else {
          buf = buf ? `${buf} ${sp}` : sp;
        }
      }
      if (buf) finalChunks.push(buf);
    }
  }

  return finalChunks;
}
