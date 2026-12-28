import { describe, expect, it } from 'vitest';
import {
  normalizeRussianForSpeech,
  splitIntoSpeechSentences,
} from '../ruSpeechNormalizer';

describe('ruSpeechNormalizer', () => {
  it('не вставляет лишние запятые перед тире и корректно чистит маркеры сносок', () => {
    const raw = 'Книга\u00AD — тихий собеседник [1], а XIX — начала XX века время перемен [*].';
    const out = normalizeRussianForSpeech(raw);
    expect(out).not.toContain(', — тихий');
    expect(out).not.toContain('[1]');
    expect(out).not.toContain('[*]');
    expect(out).toContain('Книга — тихий собеседник');
    expect(out).toContain('девятнадцатого — начала двадцатого века');
  });

  it('расшифровывает римские номера глав и восстанавливает однозначные «ё»', () => {
    const out = normalizeRussianForSpeech('Глава IV. Еще один теплый вечер в переплете');
    expect(out).toBe('Глава четвёртая. Ещё один тёплый вечер в переплёте');
  });

  it('оставляет весь абзац единым целым для гладких онлайн-нейроголосов (maxLen = 1200)', () => {
    const paragraph =
      'Вечерний свет настольной лампы мягко ложился на бумагу. За окном тихо шумел осенний сад, и никто не спешил закрывать книгу. Третья фраза продолжает ту же спокойную мысль.';
    const chunks = splitIntoSpeechSentences(paragraph, 1200);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toBe(paragraph);
  });

  it('делит длинный абзац по границам предложений для GPU-модели (maxLen = 120), не разрывая инициалы', () => {
    const paragraph =
      'Старый архивариус Н. П. Ильин бережно раскрыл том в тканевом переплёте. На полях сохранились карандашные пометки прежнего владельца книги.';
    const chunks = splitIntoSpeechSentences(paragraph, 100);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toContain('Н. П. Ильин');
  });
});
