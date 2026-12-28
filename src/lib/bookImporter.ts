import JSZip from 'jszip';
import { ParsedFb2Book } from '../types/book';
import { parseEpubBuffer } from './epubParser';
import { parseFb2FileBuffer } from './fb2Parser';
import { parseTxtBuffer } from './txtParser';

function hasZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  );
}

/**
 * Универсальный импортёр книг: автоматически определяет и парсит .fb2, .fb2.zip, .epub и .txt.
 */
export async function parseAnyBookBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'book.fb2'
): Promise<ParsedFb2Book> {
  const lower = fileName.toLowerCase();
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (lower.endsWith('.epub')) {
    return parseEpubBuffer(bytes);
  }

  if (hasZipSignature(bytes) || lower.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).map((n) => n.toLowerCase());

    // Если внутри архива структура EPUB (META-INF/container.xml или .opf)
    if (
      names.some((n) => n.endsWith('container.xml') || n.endsWith('.opf')) &&
      !names.some((n) => n.endsWith('.fb2'))
    ) {
      return parseEpubBuffer(bytes);
    }

    // Если внутри архива лежит .txt без .fb2
    const txtEntry = Object.values(zip.files).find(
      (e) => !e.dir && e.name.toLowerCase().endsWith('.txt')
    );
    const hasFb2 = Object.values(zip.files).some(
      (e) => !e.dir && e.name.toLowerCase().endsWith('.fb2')
    );
    if (txtEntry && !hasFb2) {
      const txtBuf = await txtEntry.async('uint8array');
      return parseTxtBuffer(txtBuf, txtEntry.name);
    }

    const fb2 = await parseFb2FileBuffer(bytes, fileName);
    return {
      ...fb2,
      meta: { ...fb2.meta, format: 'fb2' },
    };
  }

  if (lower.endsWith('.txt')) {
    return parseTxtBuffer(bytes, fileName);
  }

  const fb2 = await parseFb2FileBuffer(bytes, fileName);
  return {
    ...fb2,
    meta: { ...fb2.meta, format: 'fb2' },
  };
}
