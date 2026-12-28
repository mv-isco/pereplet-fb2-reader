import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BookBlocksRenderer } from '../../components/BookBlocksRenderer';
import { parseAnyBookBuffer } from '../bookImporter';
import { decodeFb2Buffer, parseFb2FileBuffer, parseFb2Xml } from '../fb2Parser';
import {
  hyphenateRussianText,
  hyphenateRussianWord,
  stripSoftHyphens,
} from '../ruHyphenator';
import {
  normalizeRussianForSpeech,
  splitIntoSpeechSentences,
} from '../ruSpeechNormalizer';
import { lookupOfflineWord } from '../wordDictionary';

/**
 * Кодирует строку с кириллицей и ASCII в байты windows-1251 для честной проверки TextDecoder.
 */
function encodeWindows1251(text: string): Uint8Array {
  const bytes: number[] = [];
  const specialMap: Record<string, number> = {
    Ё: 0xa8,
    ё: 0xb8,
    '«': 0xab,
    '»': 0xbb,
    '—': 0x97,
    '–': 0x96,
    '№': 0xb9,
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (ch in specialMap) {
      bytes.push(specialMap[ch]);
    } else if (code >= 0x0410 && code <= 0x044f) {
      // А..Я (0x0410..0x042F) -> 0xC0..0xDF; а..я (0x0430..0x044F) -> 0xE0..0xFF
      bytes.push(code - 0x0410 + 0xc0);
    } else {
      bytes.push(0x3f); // '?'
    }
  }

  return new Uint8Array(bytes);
}

/**
 * Кодирует кириллическую строку в байты KOI8-R для проверки декодера koi8-r.
 */
function encodeKoi8R(text: string): Uint8Array {
  // Таблица KOI8-R для А..Я (0x0410..0x042F) и а..я (0x0430..0x044F)
  const upperKoi8 = [
    0xe1, 0xe2, 0xf7, 0xe7, 0xe4, 0xe5, 0xf6, 0xfa, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee, 0xef,
    0xf0, 0xf2, 0xf3, 0xf4, 0xf5, 0xe6, 0xe8, 0xe3, 0xfe, 0xfb, 0xfd, 0xff, 0xf9, 0xf8, 0xfc,
    0xe0, 0xf1,
  ];
  const lowerKoi8 = upperKoi8.map((b) => b - 0x20);
  const bytes: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (ch === 'Ё') {
      bytes.push(0xb3);
    } else if (ch === 'ё') {
      bytes.push(0xa3);
    } else if (code >= 0x0410 && code <= 0x042f) {
      bytes.push(upperKoi8[code - 0x0410]);
    } else if (code >= 0x0430 && code <= 0x044f) {
      bytes.push(lowerKoi8[code - 0x0430]);
    } else {
      bytes.push(0x3f);
    }
  }
  return new Uint8Array(bytes);
}

describe('FB2 Parser & Encoding Auto-Detection', () => {
  it('корректно декодирует windows-1251 по заголовку XML без кракозябр', async () => {
    const fb2Win1251 = `<?xml version="1.0" encoding="windows-1251"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description>
    <title-info>
      <author><first-name>Антон</first-name><last-name>Чехов</last-name></author>
      <book-title>Вишнёвый сад</book-title>
      <lang>ru</lang>
    </title-info>
  </description>
  <body>
    <section>
      <title><p>Действие первое</p></title>
      <p>Комната, которая до сих пор называется детскою. Рассвет, скоро взойдёт солнце — уже май, цветут вишнёвые деревья.</p>
    </section>
  </body>
</FictionBook>`;

    const rawBytes = encodeWindows1251(fb2Win1251);
    const { xmlText, detectedEncoding } = decodeFb2Buffer(rawBytes);

    expect(detectedEncoding).toBe('windows-1251');
    expect(xmlText).toContain('Вишнёвый сад');
    expect(xmlText).toContain('Антон');
    expect(xmlText).toContain('взойдёт солнце — уже май');

    const parsed = await parseFb2FileBuffer(rawBytes, 'chekhov.fb2');
    expect(parsed.meta.title).toBe('Вишнёвый сад');
    expect(parsed.meta.author).toBe('Антон Чехов');
    expect(parsed.content.toc[0]?.title).toBe('Действие первое');
  });

  it('автоматически распознаёт windows-1251 даже если в XML отсутствует атрибут encoding', () => {
    const xmlWithoutEncoding = `<?xml version="1.0"?>
<FictionBook><description><title-info><book-title>Тёплый свет ёлки</book-title></title-info></description><body><section><p>Русский текст без указания кодировки.</p></section></body></FictionBook>`;

    const rawBytes = encodeWindows1251(xmlWithoutEncoding);
    const { xmlText, detectedEncoding } = decodeFb2Buffer(rawBytes);

    expect(detectedEncoding).toBe('windows-1251');
    expect(xmlText).toContain('Тёплый свет ёлки');
    expect(xmlText).toContain('Русский текст без указания кодировки.');
  });

  it('корректно декодирует koi8-r', () => {
    const xmlKoi8 = `<?xml version="1.0" encoding="koi8-r"?>
<FictionBook><description><title-info><book-title>Письма из деревни</book-title></title-info></description><body><section><p>Тихий осенний вечер и шелест страниц.</p></section></body></FictionBook>`;

    const rawBytes = encodeKoi8R(xmlKoi8);
    const { xmlText, detectedEncoding } = decodeFb2Buffer(rawBytes);

    expect(detectedEncoding).toBe('koi8-r');
    expect(xmlText).toContain('Письма из деревни');
    expect(xmlText).toContain('Тихий осенний вечер и шелест страниц.');
  });

  it('распаковывает и парсит архив .fb2.zip с книгой в кодировке windows-1251', async () => {
    const fb2Source = `<?xml version="1.0" encoding="windows-1251"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description>
    <title-info>
      <author><first-name>Иван</first-name><last-name>Бунин</last-name></author>
      <book-title>Антоновские яблоки</book-title>
      <sequence name="Избранная проза" number="2"/>
    </title-info>
  </description>
  <body>
    <section>
      <title><p>Глава 1</p></title>
      <p>Вспоминается мне ранняя погожая осень.</p>
    </section>
  </body>
</FictionBook>`;

    const zip = new JSZip();
    zip.file('bunin_antonovskie.fb2', encodeWindows1251(fb2Source));
    const zipBuffer = await zip.generateAsync({ type: 'arraybuffer' });

    const parsed = await parseFb2FileBuffer(zipBuffer, 'bunin_antonovskie.fb2.zip');
    expect(parsed.meta.title).toBe('Антоновские яблоки');
    expect(parsed.meta.author).toBe('Иван Бунин');
    expect(parsed.meta.sequenceName).toBe('Избранная проза');
    expect(parsed.meta.sequenceNumber).toBe('2');
    expect(parsed.meta.encoding).toBe('windows-1251');
  });

  it('корректно парсит sample.fb2: вложенное оглавление, эпиграфы, стихи, цитату и сноски', () => {
    const samplePath = resolve(process.cwd(), 'public/sample.fb2');
    const xml = readFileSync(samplePath, 'utf-8');
    const parsed = parseFb2Xml(xml, 'utf-8');

    expect(parsed.meta.title).toBe('Вечера под тёплым абажуром');
    expect(parsed.meta.author).toContain('Вересаев-Волжский');

    // Дерево оглавления: 3 главы, у первой главы есть вложенная подглава
    expect(parsed.content.toc).toHaveLength(3);
    expect(parsed.content.toc[0].title).toContain('Глава I');
    expect(parsed.content.toc[0].children).toHaveLength(1);
    expect(parsed.content.toc[0].children[0].title).toBe('Записка на полях');

    // Элементы верстки
    const types = new Set(parsed.content.blocks.map((b) => b.type));
    expect(types.has('title')).toBe(true);
    expect(types.has('subtitle')).toBe(true);
    expect(types.has('epigraph')).toBe(true);
    expect(types.has('poem')).toBe(true);
    expect(types.has('cite')).toBe(true);
    expect(types.has('empty-line')).toBe(true);

    // Сноски из <body name="notes">
    expect(Object.keys(parsed.content.notes)).toEqual([
      'note_1',
      'note_2',
      'note_3',
      'note_4',
    ]);
    expect(parsed.content.notes.note_1.plainText).toContain('Цельнотканевый переплёт');

    const html = renderToStaticMarkup(
      React.createElement(BookBlocksRenderer, {
        blocks: parsed.content.blocks,
        binaries: parsed.content.binaries,
        dropCap: true,
        hyphens: false,
        onOpenFootnote: () => {},
        onInternalLinkClick: () => {},
      })
    );
    expect(html).toContain('<span class="whitespace-nowrap">гладилка<button');
    expect(html).toContain('[2]</button>.</span> Новые книги');
    expect(html).toContain('<span class="whitespace-nowrap">верже<button');
    expect(html).toContain('[3]</button>,</span> исписанный');
  });

  it('расставляет корректные русские мягкие переносы по слогам и очищает их при копировании', () => {
    const word = hyphenateRussianWord('чернильницей');
    expect(word).toContain('\u00AD');
    // Никогда не отрывает й, ь, ъ в начало следующего слога и не оставляет 1 букву по краям
    const parts = word.split('\u00AD');
    expect(parts.length).toBeGreaterThanOrEqual(3);
    for (const part of parts) {
      expect(part.length).toBeGreaterThanOrEqual(2);
      expect(/^[йьъЙЬЪ]/.test(part)).toBe(false);
    }

    const sentence = hyphenateRussianText('Неразрезанными страницами старого переплёта.');
    expect(sentence).toContain('\u00AD');
    expect(stripSoftHyphens(sentence)).toBe('Неразрезанными страницами старого переплёта.');
  });

  it('парсит книги формата .epub через универсальный импортёр', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
        <rootfiles>
          <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
        </rootfiles>
      </container>`
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="UTF-8"?>
      <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Капитанская дочка</dc:title>
          <dc:creator>Александр Пушкин</dc:creator>
          <dc:language>ru</dc:language>
        </metadata>
        <manifest>
          <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine>
          <itemref idref="ch1"/>
        </spine>
      </package>`
    );
    zip.file(
      'OEBPS/ch1.xhtml',
      `<html><body><h1>Глава I. Сержант гвардии</h1><p>Отец мой Андрей Петрович Гринёв в молодости своей служил при графе Минихе.</p></body></html>`
    );

    const epubBuf = await zip.generateAsync({ type: 'arraybuffer' });
    const parsed = await parseAnyBookBuffer(epubBuf, 'pushkin.epub');

    expect(parsed.meta.format).toBe('epub');
    expect(parsed.meta.title).toBe('Капитанская дочка');
    expect(parsed.meta.author).toBe('Александр Пушкин');
    expect(parsed.content.toc[0]?.title).toBe('Глава I. Сержант гвардии');
    expect(parsed.content.blocks.some((b) => b.plainText.includes('Андрей Петрович'))).toBe(true);
  });

  it('парсит русские .txt файлы в кодировке windows-1251 с разбивкой на главы', async () => {
    const txtWin1251 = encodeWindows1251(
      `Глава 1. Утро\n\nСолнце тихо поднималось над старым садом.\n\nГлава 2. Вечер\n\nВ библиотеке зажгли зелёную лампу.`
    );
    const parsed = await parseAnyBookBuffer(txtWin1251, 'Иван Тургенев - Записки.txt');

    expect(parsed.meta.format).toBe('txt');
    expect(parsed.meta.author).toBe('Иван Тургенев');
    expect(parsed.meta.title).toBe('Записки');
    expect(parsed.content.toc).toHaveLength(2);
    expect(parsed.content.toc[1]?.title).toBe('Глава 2. Вечер');
  });

  it('находит редкие книжные слова во встроенном офлайн-словаре даже в косвенных падежах', () => {
    const hit1 = lookupOfflineWord('коленкора');
    expect(hit1?.word).toBe('коленкор');
    expect(hit1?.definition).toContain('хлопчатобумажная ткань');

    const hit2 = lookupOfflineWord('верже');
    expect(hit2?.word).toBe('верже');

    const hit3 = lookupOfflineWord('гладилкой');
    expect(hit3?.word).toBe('гладилка');
  });

  it('нормализует русский литературный текст для нейроголоса (убирает сноски [1], раскрывает римские главы и века, делит фразы)', () => {
    const raw =
      'Глава II. В тканевом переплете[1] XIX — начала XX века еще хранился теплый свет.';
    const speech = normalizeRussianForSpeech(raw);

    expect(speech).not.toContain('[1]');
    expect(speech).toContain('Глава вторая');
    expect(speech).toContain('переплёте');
    expect(speech).toContain('девятнадцатого');
    expect(speech).toContain('двадцатого века');
    expect(speech).toContain('ещё');
    expect(speech).toContain('тёплый');

    const sentences = splitIntoSpeechSentences(
      'Первое предложение в абзаце. Второе длинное предложение о тихом вечернем чтении под лампой.',
      45
    );
    expect(sentences).toHaveLength(2);
  });
});
