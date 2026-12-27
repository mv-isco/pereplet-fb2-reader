const SOFT_HYPHEN = '\u00AD';

const RU_VOWELS = new Set('аеёиоуыэюяАЕЁИОУЫЭЮЯ');
const RU_CONSONANTS = new Set('бвгджзклмнпрстфхцчшщБВГДЖЗКЛМНПРСТФХЦЧШЩ');
const RU_SIGNS = new Set('йьъЙЬЪ');

const CYRILLIC_WORD_RE = /[а-яёА-ЯЁ]{6,}/g;

function classifyChar(ch: string): 'V' | 'C' | 'S' | 'O' {
  if (RU_VOWELS.has(ch)) return 'V';
  if (RU_CONSONANTS.has(ch)) return 'C';
  if (RU_SIGNS.has(ch)) return 'S';
  return 'O';
}

/**
 * Расставляет мягкие переносы (\u00AD) в русском слове по слоговым правилам Христова — Шихова.
 */
export function hyphenateRussianWord(word: string): string {
  if (word.length < 6) return word;

  // Группируем каждую букву вместе с примыкающими справа знаками (й, ь, ъ),
  // чтобы никогда не отрывать их на новую строку.
  const units: { text: string; kind: 'V' | 'C' }[] = [];

  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    const cls = classifyChar(ch);
    if (cls === 'S') {
      if (units.length > 0) {
        units[units.length - 1].text += ch;
      } else {
        units.push({ text: ch, kind: 'C' });
      }
    } else if (cls === 'V') {
      units.push({ text: ch, kind: 'V' });
    } else {
      units.push({ text: ch, kind: 'C' });
    }
  }

  // Считаем гласные: слово без минимум двух слогов не переносим
  let vowelCount = 0;
  for (const u of units) {
    if (u.kind === 'V') vowelCount += 1;
  }
  if (vowelCount < 2 || units.length < 3) return word;

  // Находим индексы гласных юнитов
  const vowelIndices: number[] = [];
  for (let i = 0; i < units.length; i++) {
    if (units[i].kind === 'V') vowelIndices.push(i);
  }

  // breakAfterUnit[k] === true означает мягкий перенос после units[k]
  const breakAfter = new Set<number>();

  for (let v = 0; v < vowelIndices.length - 1; v++) {
    const leftV = vowelIndices[v];
    const rightV = vowelIndices[v + 1];
    const consonantsBetween = rightV - leftV - 1;

    if (consonantsBetween === 0) {
      // V - V (по-эзия, те-атр)
      breakAfter.add(leftV);
    } else if (consonantsBetween === 1) {
      // V - C V (бу-ма-га, пе-ре-плёт)
      breakAfter.add(leftV);
    } else if (consonantsBetween === 2) {
      // V C - C V (книж-ный, ком-на-та)
      breakAfter.add(leftV + 1);
    } else if (consonantsBetween === 3) {
      // V C - C C V (быст-рый, встре-ча -> вст-ре-ча / ост-ров)
      breakAfter.add(leftV + 1);
    } else {
      // 4+ согласных подряд: делим после второй согласной (про-стран-ство)
      breakAfter.add(leftV + 2);
    }
  }

  // Собираем слово с проверкой: минимум 2 буквы слева и минимум 2 буквы справа от каждого переноса
  const totalChars = word.length;
  let consumedChars = 0;
  let result = '';

  for (let i = 0; i < units.length; i++) {
    result += units[i].text;
    consumedChars += units[i].text.length;
    const remainingChars = totalChars - consumedChars;

    if (breakAfter.has(i) && consumedChars >= 2 && remainingChars >= 2) {
      result += SOFT_HYPHEN;
    }
  }

  return result;
}

/**
 * Расставляет мягкие переносы во всех русских словах строки.
 */
export function hyphenateRussianText(text: string): string {
  if (!text || text.length < 6) return text;
  if (text.includes(SOFT_HYPHEN)) return text;
  return text.replace(CYRILLIC_WORD_RE, hyphenateRussianWord);
}

/**
 * Очищает строку от мягких переносов (для буфера обмена, поиска и экспорта цитат).
 */
export function stripSoftHyphens(text: string): string {
  return text.replace(/\u00AD/g, '');
}
