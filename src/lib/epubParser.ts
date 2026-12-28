import JSZip from 'jszip';
import {
  BookBlock,
  FootnoteItem,
  InlineNode,
  ParsedFb2Book,
  TocItem,
} from '../types/book';

function resolveRelativePath(baseDir: string, relHref: string): string {
  const cleanHref = decodeURIComponent(relHref.split('#')[0]);
  if (!baseDir) return cleanHref.replace(/^\/+/, '');
  const stack = baseDir.split('/').filter(Boolean);
  for (const part of cleanHref.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function getDirName(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function localTag(el: Element): string {
  return (el.localName || el.tagName.split(':').pop() || '').toLowerCase();
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function inlinePlain(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === 'text' || n.type === 'code') return n.text;
      if (n.type === 'note-ref') return n.label;
      if (n.type === 'image') return n.alt || '';
      return inlinePlain(n.children);
    })
    .join('');
}

export async function parseEpubBuffer(
  input: ArrayBuffer | Uint8Array
): Promise<ParsedFb2Book> {
  const zip = await JSZip.loadAsync(input);
  const parser = new DOMParser();

  const findZipFile = (targetPath: string) => {
    const normalized = targetPath.replace(/^\/+/, '');
    if (zip.files[normalized]) return zip.files[normalized];
    const lower = normalized.toLowerCase();
    const matchKey = Object.keys(zip.files).find((k) => k.toLowerCase() === lower);
    return matchKey ? zip.files[matchKey] : null;
  };

  // 1. Читаем META-INF/container.xml
  const containerEntry = findZipFile('META-INF/container.xml');
  let opfPath = '';
  if (containerEntry) {
    const containerXml = await containerEntry.async('string');
    const containerDoc = parser.parseFromString(containerXml, 'text/xml');
    const rootfile = Array.from(containerDoc.getElementsByTagName('*')).find(
      (el) => localTag(el) === 'rootfile'
    );
    opfPath = rootfile?.getAttribute('full-path') || '';
  }

  if (!opfPath) {
    const fallbackOpf = Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('.opf'));
    if (!fallbackOpf) {
      throw new Error('В файле EPUB не найден пакет метаданных (.opf)');
    }
    opfPath = fallbackOpf;
  }

  const opfEntry = findZipFile(opfPath);
  if (!opfEntry) {
    throw new Error('Не удалось открыть манифест книги EPUB');
  }

  const opfDir = getDirName(opfPath);
  const opfXml = await opfEntry.async('string');
  const opfDoc = parser.parseFromString(opfXml, 'text/xml');

  const allOpfEls = Array.from(opfDoc.getElementsByTagName('*'));
  const findMetaText = (tag: string) =>
    allOpfEls
      .find((el) => localTag(el) === tag)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();

  const title = findMetaText('title') || 'Без названия';
  const creators = allOpfEls
    .filter((el) => localTag(el) === 'creator')
    .map((el) => el.textContent?.trim() || '')
    .filter(Boolean);
  const author = creators.length > 0 ? creators.join(', ') : 'Неизвестный автор';
  const lang = (findMetaText('language') || 'ru').split('-')[0].toLowerCase();
  const rawDesc = findMetaText('description');
  const annotation = rawDesc
    ? rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    : undefined;
  const yearMatch = findMetaText('date')?.match(/\d{4}/);
  const year = yearMatch ? yearMatch[0] : undefined;

  // 2. Манифест ресурсов
  const manifestById = new Map<
    string,
    { id: string; href: string; fullPath: string; mediaType: string; properties: string }
  >();
  for (const el of allOpfEls) {
    if (localTag(el) === 'item') {
      const id = el.getAttribute('id') || '';
      const href = el.getAttribute('href') || '';
      const mediaType = el.getAttribute('media-type') || '';
      const properties = el.getAttribute('properties') || '';
      if (id && href) {
        manifestById.set(id, {
          id,
          href,
          fullPath: resolveRelativePath(opfDir, href),
          mediaType,
          properties,
        });
      }
    }
  }

  // Загружаем изображения в binaries
  const binaries: Record<string, string> = {};
  for (const item of manifestById.values()) {
    if (item.mediaType.startsWith('image/')) {
      const imgEntry = findZipFile(item.fullPath);
      if (imgEntry) {
        const bytes = await imgEntry.async('uint8array');
        const b64 = uint8ToBase64(bytes);
        binaries[item.fullPath] = `data:${item.mediaType};base64,${b64}`;
      }
    }
  }

  // Определяем обложку EPUB
  let coverDataUrl: string | undefined;
  const coverMetaEl = allOpfEls.find(
    (el) =>
      localTag(el) === 'meta' &&
      (el.getAttribute('name') || '').toLowerCase() === 'cover'
  );
  const coverIdFromMeta = coverMetaEl?.getAttribute('content') || '';
  if (coverIdFromMeta && manifestById.has(coverIdFromMeta)) {
    const full = manifestById.get(coverIdFromMeta)!.fullPath;
    coverDataUrl = binaries[full];
  }
  if (!coverDataUrl) {
    const propCover = Array.from(manifestById.values()).find(
      (i) =>
        i.properties.includes('cover-image') ||
        (i.mediaType.startsWith('image/') && i.href.toLowerCase().includes('cover'))
    );
    if (propCover) coverDataUrl = binaries[propCover.fullPath];
  }

  // 3. Оглавление из NCX или Nav (карта путь -> название главы)
  const navLabelsByPath = new Map<string, string>();
  const navItem =
    Array.from(manifestById.values()).find((i) => i.properties.includes('nav')) ??
    Array.from(manifestById.values()).find((i) => i.mediaType.includes('dtbncx'));

  if (navItem) {
    const navEntry = findZipFile(navItem.fullPath);
    if (navEntry) {
      const navStr = await navEntry.async('string');
      const navDir = getDirName(navItem.fullPath);
      if (navItem.mediaType.includes('dtbncx')) {
        const ncxDoc = parser.parseFromString(navStr, 'text/xml');
        const navPoints = Array.from(ncxDoc.getElementsByTagName('*')).filter(
          (el) => localTag(el) === 'navpoint'
        );
        for (const np of navPoints) {
          const textEl = Array.from(np.getElementsByTagName('*')).find(
            (el) => localTag(el) === 'text'
          );
          const contentEl = Array.from(np.getElementsByTagName('*')).find(
            (el) => localTag(el) === 'content'
          );
          const label = textEl?.textContent?.replace(/\s+/g, ' ').trim();
          const src = contentEl?.getAttribute('src');
          if (label && src) {
            const p = resolveRelativePath(navDir, src);
            if (!navLabelsByPath.has(p)) navLabelsByPath.set(p, label);
          }
        }
      } else {
        const navHtml = parser.parseFromString(navStr, 'text/html');
        const links = Array.from(navHtml.querySelectorAll('nav a[href]'));
        for (const a of links) {
          const label = a.textContent?.replace(/\s+/g, ' ').trim();
          const href = a.getAttribute('href');
          if (label && href) {
            const p = resolveRelativePath(navDir, href);
            if (!navLabelsByPath.has(p)) navLabelsByPath.set(p, label);
          }
        }
      }
    }
  }

  // 4. Читаем Spine по порядку
  const spineRefs = allOpfEls
    .filter((el) => localTag(el) === 'itemref')
    .map((el) => el.getAttribute('idref') || '')
    .filter((idref) => manifestById.has(idref));

  const blocks: BookBlock[] = [];
  const toc: TocItem[] = [];
  const notes: Record<string, FootnoteItem> = {};
  let sectionCounter = 0;

  const parseHtmlInline = (node: Element, chapterDir: string): InlineNode[] => {
    const out: InlineNode[] = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      if (child.nodeType === 3) {
        const txt = (child.nodeValue || '').replace(/\s+/g, ' ');
        if (txt) out.push({ type: 'text', text: txt });
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const tag = localTag(el);

      if (tag === 'em' || tag === 'i') {
        out.push({ type: 'emphasis', children: parseHtmlInline(el, chapterDir) });
      } else if (tag === 'strong' || tag === 'b') {
        out.push({ type: 'strong', children: parseHtmlInline(el, chapterDir) });
      } else if (tag === 'del' || tag === 's') {
        out.push({ type: 'strikethrough', children: parseHtmlInline(el, chapterDir) });
      } else if (tag === 'sub') {
        out.push({ type: 'sub', children: parseHtmlInline(el, chapterDir) });
      } else if (tag === 'sup') {
        out.push({ type: 'sup', children: parseHtmlInline(el, chapterDir) });
      } else if (tag === 'code') {
        out.push({ type: 'code', text: el.textContent || '' });
      } else if (tag === 'br') {
        out.push({ type: 'text', text: ' ' });
      } else if (tag === 'img' || tag === 'image') {
        const src =
          el.getAttribute('src') ||
          el.getAttribute('xlink:href') ||
          el.getAttribute('href') ||
          '';
        if (src) {
          const imgPath = resolveRelativePath(chapterDir, src);
          if (binaries[imgPath]) {
            out.push({
              type: 'image',
              imageId: imgPath,
              alt: el.getAttribute('alt') || undefined,
            });
          }
        }
      } else if (tag === 'a') {
        const epubType = (
          el.getAttribute('epub:type') ||
          el.getAttribute('role') ||
          ''
        ).toLowerCase();
        const href = el.getAttribute('href') || '';
        const hashIdx = href.indexOf('#');
        const frag = hashIdx !== -1 ? href.slice(hashIdx + 1) : '';
        const label = (el.textContent || '').trim() || '[*]';

        if (frag && (epubType.includes('noteref') || epubType.includes('doc-noteref'))) {
          out.push({ type: 'note-ref', noteId: frag, label });
        } else {
          out.push({
            type: 'link',
            href: frag ? `#${frag}` : href || '#',
            children: parseHtmlInline(el, chapterDir),
          });
        }
      } else {
        out.push(...parseHtmlInline(el, chapterDir));
      }
    }
    return out;
  };

  for (const idref of spineRefs) {
    const item = manifestById.get(idref)!;
    if (item.properties.includes('nav')) continue;
    const entry = findZipFile(item.fullPath);
    if (!entry) continue;

    const htmlStr = await entry.async('string');
    const doc = parser.parseFromString(htmlStr, 'text/html');
    const body = doc.body;
    if (!body) continue;

    const chapterDir = getDirName(item.fullPath);

    // Собираем сноски <aside epub:type="footnote">
    const asides = Array.from(body.querySelectorAll('aside, [role="doc-footnote"]'));
    for (const aside of asides) {
      const id = aside.getAttribute('id')?.trim();
      if (id) {
        const inline = parseHtmlInline(aside, chapterDir);
        const plain = inlinePlain(inline).trim();
        if (plain) {
          notes[id] = {
            id,
            title: id.replace(/[^0-9]/g, '') || 'Примечание',
            paragraphs: [inline],
            plainText: plain,
          };
        }
        aside.remove();
      }
    }

    sectionCounter += 1;
    let currentSecId = `epub-sec-${sectionCounter}`;
    const startIdx = blocks.length;
    let needFirstPara = true;
    let allowDropCap = true;
    let recordedChapterToc = false;

    const navChapterTitle = navLabelsByPath.get(item.fullPath);

    const walkBody = (container: Element) => {
      for (let i = 0; i < container.children.length; i++) {
        const el = container.children[i];
        const tag = localTag(el);
        const anchorId = el.getAttribute('id')?.trim() || undefined;

        if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
          const inline = parseHtmlInline(el, chapterDir);
          const plain = inlinePlain(inline).trim();
          if (plain) {
            const level = tag === 'h1' || tag === 'h2' ? 1 : 2;
            if (recordedChapterToc && level === 1) {
              sectionCounter += 1;
              currentSecId = `epub-sec-${sectionCounter}`;
            }
            const bIdx = blocks.length;
            blocks.push({
              type: 'title',
              index: bIdx,
              sectionId: currentSecId,
              anchorId,
              level,
              lines: [inline],
              plainText: plain,
            });
            toc.push({
              id: currentSecId,
              title: plain,
              blockIndex: bIdx,
              level,
              children: [],
            });
            recordedChapterToc = true;
            needFirstPara = true;
            allowDropCap = level === 1;
          }
        } else if (tag === 'p') {
          // Проверяем, нет ли внутри <p> единственной крупной картинки
          const imgs = el.querySelectorAll('img, image');
          const textOnly = (el.textContent || '').trim();
          if (imgs.length === 1 && !textOnly) {
            const imgEl = imgs[0];
            const src =
              imgEl.getAttribute('src') ||
              imgEl.getAttribute('xlink:href') ||
              imgEl.getAttribute('href') ||
              '';
            const imgPath = resolveRelativePath(chapterDir, src);
            if (binaries[imgPath]) {
              blocks.push({
                type: 'image',
                index: blocks.length,
                sectionId: currentSecId,
                anchorId,
                imageId: imgPath,
                alt: imgEl.getAttribute('alt') || undefined,
                plainText: imgEl.getAttribute('alt') || '',
              });
              continue;
            }
          }

          const inline = parseHtmlInline(el, chapterDir);
          const plain = inlinePlain(inline).trim();
          if (inline.length > 0 && plain) {
            blocks.push({
              type: 'paragraph',
              index: blocks.length,
              sectionId: currentSecId,
              anchorId,
              content: inline,
              isFirstInSection: needFirstPara,
              allowDropCap,
              plainText: plain,
            });
            needFirstPara = false;
            allowDropCap = false;
          }
        } else if (tag === 'blockquote') {
          const inline = parseHtmlInline(el, chapterDir);
          const plain = inlinePlain(inline).trim();
          if (plain) {
            blocks.push({
              type: 'cite',
              index: blocks.length,
              sectionId: currentSecId,
              anchorId,
              paragraphs: [inline],
              authors: [],
              plainText: plain,
            });
          }
        } else if (tag === 'hr') {
          blocks.push({
            type: 'empty-line',
            index: blocks.length,
            sectionId: currentSecId,
            plainText: '',
          });
          needFirstPara = true;
        } else if (tag === 'img' || tag === 'image' || tag === 'svg') {
          const imgNode = tag === 'svg' ? el.querySelector('image') : el;
          const src =
            imgNode?.getAttribute('src') ||
            imgNode?.getAttribute('xlink:href') ||
            imgNode?.getAttribute('href') ||
            '';
          if (src) {
            const imgPath = resolveRelativePath(chapterDir, src);
            if (binaries[imgPath]) {
              blocks.push({
                type: 'image',
                index: blocks.length,
                sectionId: currentSecId,
                anchorId,
                imageId: imgPath,
                alt: imgNode?.getAttribute('alt') || undefined,
                plainText: '',
              });
            }
          }
        } else if (
          tag === 'div' ||
          tag === 'section' ||
          tag === 'article' ||
          tag === 'main' ||
          tag === 'figure' ||
          tag === 'ul' ||
          tag === 'ol'
        ) {
          if (tag === 'ul' || tag === 'ol') {
            for (const li of Array.from(el.children)) {
              const inline = parseHtmlInline(li, chapterDir);
              const plain = inlinePlain(inline).trim();
              if (plain) {
                blocks.push({
                  type: 'paragraph',
                  index: blocks.length,
                  sectionId: currentSecId,
                  content: [{ type: 'text', text: '• ' }, ...inline],
                  isFirstInSection: true,
                  allowDropCap: false,
                  plainText: `• ${plain}`,
                });
              }
            }
          } else {
            walkBody(el);
          }
        }
      }
    };

    walkBody(body);

    if (!recordedChapterToc && navChapterTitle && blocks.length > startIdx) {
      toc.push({
        id: currentSecId,
        title: navChapterTitle,
        blockIndex: startIdx,
        level: 1,
        children: [],
      });
    }
  }

  return {
    meta: {
      title,
      author,
      format: 'epub',
      annotation,
      lang,
      year,
      coverDataUrl,
      totalBlocks: blocks.length,
      encoding: 'epub (utf-8)',
    },
    content: {
      toc,
      blocks,
      notes,
      binaries,
    },
  };
}
