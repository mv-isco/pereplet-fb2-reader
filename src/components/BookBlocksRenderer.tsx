import React from 'react';
import { MessageSquare } from 'lucide-react';
import { BookBlock, HighlightItem, InlineNode } from '../types/book';
import { hyphenateRussianText, stripSoftHyphens } from '../lib/ruHyphenator';

interface InlineRendererProps {
  nodes: InlineNode[];
  binaries: Record<string, string>;
  hyphens?: boolean;
  highlights?: HighlightItem[];
  onOpenFootnote: (noteId: string, anchorEl: HTMLElement) => void;
  onInternalLinkClick?: (targetId: string) => void;
  onOpenImage?: (src: string, caption?: string) => void;
}

function resolveBinary(binaries: Record<string, string>, imageId: string): string | undefined {
  if (binaries[imageId]) return binaries[imageId];
  const lower = imageId.toLowerCase();
  const key = Object.keys(binaries).find((k) => k.toLowerCase() === lower);
  return key ? binaries[key] : undefined;
}

function applyTextHighlights(
  rawText: string,
  hyphens: boolean,
  highlights?: HighlightItem[]
): React.ReactNode {
  const formatChunk = (chunk: string) => (hyphens ? hyphenateRussianText(chunk) : chunk);

  if (!highlights || highlights.length === 0) {
    return formatChunk(rawText);
  }

  const cleanSource = stripSoftHyphens(rawText);
  for (const hl of highlights) {
    const needle = stripSoftHyphens(hl.text).trim();
    if (needle.length < 3) continue;
    const idx = cleanSource.indexOf(needle);
    if (idx !== -1) {
      const before = cleanSource.slice(0, idx);
      const matched = cleanSource.slice(idx, idx + needle.length);
      const after = cleanSource.slice(idx + needle.length);
      return (
        <>
          {before ? formatChunk(before) : null}
          <mark className={`book-highlight-${hl.color} text-paper-text`}>
            {formatChunk(matched)}
          </mark>
          {after ? formatChunk(after) : null}
        </>
      );
    }
  }

  return formatChunk(rawText);
}

export const InlineRenderer: React.FC<InlineRendererProps> = ({
  nodes,
  binaries,
  hyphens = false,
  highlights,
  onOpenFootnote,
  onInternalLinkClick,
  onOpenImage,
}) => {
  const workingNodes = nodes.map((n) => (n.type === 'text' ? { ...n } : n));
  const noteAttachments = new Map<
    number,
    { leadingWord: string; trailingPunct: string }
  >();

  for (let i = 0; i < workingNodes.length; i++) {
    if (workingNodes[i].type !== 'note-ref') continue;
    let leadingWord = '';
    let trailingPunct = '';

    const prev = i > 0 ? workingNodes[i - 1] : null;
    if (prev && prev.type === 'text') {
      const m = prev.text.match(/(\S+)$/);
      if (m) {
        leadingWord = m[1];
        prev.text = prev.text.slice(0, prev.text.length - leadingWord.length);
      }
    }

    const next = i < workingNodes.length - 1 ? workingNodes[i + 1] : null;
    if (next && next.type === 'text') {
      const m = next.text.match(/^([.,;:!?»)]+)/);
      if (m) {
        trailingPunct = m[1];
        next.text = next.text.slice(trailingPunct.length);
      }
    }

    noteAttachments.set(i, { leadingWord, trailingPunct });
  }

  return (
    <>
      {workingNodes.map((node, idx) => {
        switch (node.type) {
          case 'text': {
            if (!node.text) return null;
            return (
              <React.Fragment key={idx}>
                {applyTextHighlights(node.text, hyphens, highlights)}
              </React.Fragment>
            );
          }
          case 'emphasis':
            return (
              <em key={idx} className="italic">
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  highlights={highlights}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                  onOpenImage={onOpenImage}
                />
              </em>
            );
          case 'strong':
            return (
              <strong key={idx} className="font-semibold">
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  highlights={highlights}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                  onOpenImage={onOpenImage}
                />
              </strong>
            );
          case 'strikethrough':
            return (
              <del key={idx} className="line-through opacity-80">
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                  onOpenImage={onOpenImage}
                />
              </del>
            );
          case 'sub':
            return (
              <sub key={idx} className="text-[0.75em]">
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                />
              </sub>
            );
          case 'sup':
            return (
              <sup key={idx} className="text-[0.75em]">
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                />
              </sup>
            );
          case 'code':
            return (
              <code
                key={idx}
                className="rounded bg-paper-panel px-1.5 py-0.5 font-mono text-[0.88em]"
              >
                {node.text}
              </code>
            );
          case 'image': {
            const src = resolveBinary(binaries, node.imageId);
            if (!src) return null;
            return (
              <img
                key={idx}
                src={src}
                alt={node.alt || 'Встроенная иллюстрация'}
                onClick={(e) => {
                  if (onOpenImage) {
                    e.stopPropagation();
                    onOpenImage(src, node.alt);
                  }
                }}
                className="mx-1 inline-block max-h-24 cursor-zoom-in rounded align-middle"
              />
            );
          }
          case 'note-ref': {
            const attached = noteAttachments.get(idx);
            const wordPart = attached?.leadingWord
              ? hyphens
                ? hyphenateRussianText(attached.leadingWord)
                : attached.leadingWord
              : '';
            return (
              <span key={idx} className="whitespace-nowrap">
                {wordPart}
                <button
                  type="button"
                  data-footnote-trigger="true"
                  aria-label={`Сноска ${node.label}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const btn = e.currentTarget;
                    onOpenFootnote(node.noteId, btn);
                    btn.blur();
                  }}
                  title={`Показать примечание ${node.label}`}
                  className="ml-[2px] mr-0 inline-flex items-center rounded-md bg-paper-accentSoft px-1 py-0.5 align-super font-sans text-[0.66em] font-semibold leading-none text-paper-accent transition-colors hover:bg-paper-accent hover:text-paper-accentText select-none"
                >
                  {node.label}
                </button>
                {attached?.trailingPunct ?? ''}
              </span>
            );
          }
          case 'link': {
            const isInternal = node.href.startsWith('#');
            return (
              <a
                key={idx}
                href={node.href}
                target={isInternal ? undefined : '_blank'}
                rel={isInternal ? undefined : 'noopener noreferrer'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isInternal) {
                    e.preventDefault();
                    const id = node.href.slice(1);
                    if (id && onInternalLinkClick) {
                      onInternalLinkClick(id);
                    }
                  }
                }}
                className="text-paper-accent underline decoration-paper-accent/40 underline-offset-4 hover:decoration-paper-accent"
              >
                <InlineRenderer
                  nodes={node.children}
                  binaries={binaries}
                  hyphens={hyphens}
                  onOpenFootnote={onOpenFootnote}
                  onInternalLinkClick={onInternalLinkClick}
                />
              </a>
            );
          }
          default:
            return null;
        }
      })}
    </>
  );
};

interface BookBlocksRendererProps {
  blocks: BookBlock[];
  binaries: Record<string, string>;
  dropCap: boolean;
  hyphens: boolean;
  chapterPageBreak?: boolean;
  paperPageMap?: Map<number, number>;
  focusedBlockIndex?: number | null;
  ttsBlockIndex?: number | null;
  highlightsByBlock?: Map<number, HighlightItem[]>;
  pulsedBlockIndex?: number | null;
  onOpenFootnote: (noteId: string, anchorEl: HTMLElement) => void;
  onInternalLinkClick: (targetId: string) => void;
  onOpenImage?: (src: string, caption?: string) => void;
  onOpenNotesDrawer?: () => void;
}

export const BookBlocksRenderer: React.FC<BookBlocksRendererProps> = React.memo(
  ({
    blocks,
    binaries,
    dropCap,
    hyphens,
    chapterPageBreak = false,
    paperPageMap,
    focusedBlockIndex,
    ttsBlockIndex,
    highlightsByBlock,
    pulsedBlockIndex,
    onOpenFootnote,
    onInternalLinkClick,
    onOpenImage,
    onOpenNotesDrawer,
  }) => {
    let seenFirstMainChapter = false;

    return (
      <>
        {blocks.map((block) => {
          const isPulsed = pulsedBlockIndex === block.index;
          const isFocused = focusedBlockIndex === block.index;
          const isTts = ttsBlockIndex === block.index;
          const paperPageNum = paperPageMap?.get(block.index);
          const blockHighlights = highlightsByBlock?.get(block.index);
          const noteItems = blockHighlights?.filter((h) => h.note && h.note.trim());

          const commonAttrs = {
            'data-block-index': block.index,
            'data-section-id': block.sectionId,
            'data-anchor-id': 'anchorId' in block ? block.anchorId : undefined,
            'data-focus-active': isFocused ? 'true' : undefined,
            'data-tts-active': isTts ? 'true' : undefined,
          };

          switch (block.type) {
            case 'title': {
              const isBookHeader = block.level === 0;
              const isMainChapter = block.level === 1;
              const shouldBreakBefore =
                chapterPageBreak && isMainChapter && seenFirstMainChapter;
              if (isMainChapter) {
                seenFirstMainChapter = true;
              }
              return (
                <header
                  key={block.index}
                  {...commonAttrs}
                  className={`book-heading-keep text-center ${
                    shouldBreakBefore ? 'book-chapter-break pt-4' : ''
                  } ${
                    isBookHeader
                      ? 'mb-10 mt-4'
                      : isMainChapter
                        ? 'mb-7 mt-12 first:mt-2'
                        : 'mb-5 mt-9'
                  } ${isPulsed ? 'book-search-target-pulse' : ''}`}
                >
                  {block.lines.map((line, lIdx) => (
                    <h2
                      key={lIdx}
                      className={
                        isBookHeader
                          ? lIdx === 0 && block.lines.length > 1
                            ? 'mb-2 text-[0.95em] font-normal italic text-paper-muted'
                            : 'text-[1.65em] font-semibold leading-[1.25] tracking-[-0.015em] text-paper-text'
                          : isMainChapter
                            ? 'mt-1 text-[1.38em] font-semibold leading-[1.3] tracking-[-0.012em] text-paper-text'
                            : 'mt-1 text-[1.16em] font-semibold leading-[1.35] text-paper-text'
                      }
                    >
                      <InlineRenderer
                        nodes={line}
                        binaries={binaries}
                        hyphens={false}
                        onOpenFootnote={onOpenFootnote}
                        onInternalLinkClick={onInternalLinkClick}
                      />
                    </h2>
                  ))}
                  {(isBookHeader || isMainChapter) && (
                    <div
                      aria-hidden="true"
                      className="mx-auto mt-4 h-[1px] w-12 bg-paper-borderStrong"
                    />
                  )}
                </header>
              );
            }

            case 'subtitle':
              return (
                <h3
                  key={block.index}
                  {...commonAttrs}
                  className={`book-heading-keep my-5 text-center text-[1.05em] italic leading-snug text-paper-muted ${
                    isPulsed ? 'book-search-target-pulse' : ''
                  }`}
                >
                  <InlineRenderer
                    nodes={block.content}
                    binaries={binaries}
                    hyphens={false}
                    onOpenFootnote={onOpenFootnote}
                    onInternalLinkClick={onInternalLinkClick}
                  />
                </h3>
              );

            case 'paragraph': {
              const startsWithDirectSpeech = /^[—–-]/.test(block.plainText.trim());
              const enableDropCap =
                dropCap &&
                Boolean(block.allowDropCap ?? false) &&
                block.plainText.length >= 45 &&
                !startsWithDirectSpeech;

              return (
                <p
                  key={block.index}
                  {...commonAttrs}
                  className={`book-paragraph relative ${
                    block.isFirstInSection ? 'book-paragraph--first' : ''
                  } ${enableDropCap ? 'book-dropcap' : ''} ${
                    isPulsed ? 'book-search-target-pulse' : ''
                  }`}
                >
                  {paperPageNum && (
                    <span
                      aria-label={`Условная бумажная страница ${paperPageNum}`}
                      className="pointer-events-none select-none font-sans text-[10px] tabular-nums text-paper-muted/60 xl:absolute xl:-right-16 xl:top-1 xl:w-12 xl:text-left max-xl:mr-2 max-xl:inline-block max-xl:rounded max-xl:bg-paper-panel/70 max-xl:px-1.5 max-xl:py-0.2 max-xl:indent-0"
                    >
                      с. {paperPageNum}
                    </span>
                  )}
                  <InlineRenderer
                    nodes={block.content}
                    binaries={binaries}
                    hyphens={hyphens}
                    highlights={blockHighlights}
                    onOpenFootnote={onOpenFootnote}
                    onInternalLinkClick={onInternalLinkClick}
                    onOpenImage={onOpenImage}
                  />
                  {noteItems && noteItems.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenNotesDrawer?.();
                      }}
                      title={noteItems[0].note}
                      aria-label="Открыть заметку к этому абзацу"
                      className="ml-1.5 inline-flex items-center gap-1 rounded-md bg-paper-panel px-1.5 py-0.5 align-middle font-sans text-[0.68em] font-medium text-paper-accent transition-colors hover:bg-paper-accentSoft"
                    >
                      <MessageSquare className="h-2.5 w-2.5" />
                    </button>
                  )}
                </p>
              );
            }

            case 'epigraph':
              return (
                <blockquote
                  key={block.index}
                  {...commonAttrs}
                  className={`book-keep-together my-6 ml-auto max-w-[82%] text-left text-[0.92em] italic leading-[1.62] text-paper-muted sm:max-w-[72%] ${
                    isPulsed ? 'book-search-target-pulse' : ''
                  }`}
                >
                  {block.paragraphs.map((p, pIdx) => (
                    <p key={pIdx} className="mb-1.5 last:mb-0">
                      <InlineRenderer
                        nodes={p}
                        binaries={binaries}
                        hyphens={hyphens}
                        highlights={blockHighlights}
                        onOpenFootnote={onOpenFootnote}
                        onInternalLinkClick={onInternalLinkClick}
                      />
                    </p>
                  ))}
                  {block.authors.map((a, aIdx) => (
                    <footer
                      key={aIdx}
                      className="mt-2 text-right text-[0.92em] not-italic text-paper-muted"
                    >
                      —{' '}
                      <InlineRenderer
                        nodes={a}
                        binaries={binaries}
                        hyphens={false}
                        onOpenFootnote={onOpenFootnote}
                        onInternalLinkClick={onInternalLinkClick}
                      />
                    </footer>
                  ))}
                </blockquote>
              );

            case 'poem':
              return (
                <div
                  key={block.index}
                  {...commonAttrs}
                  className={`my-7 flex justify-center ${
                    isPulsed ? 'book-search-target-pulse' : ''
                  }`}
                >
                  <div className="inline-block max-w-full text-left">
                    {block.title && block.title.length > 0 && (
                      <div className="mb-3.5 text-center font-semibold text-paper-text">
                        {block.title.map((line, idx) => (
                          <div key={idx}>
                            <InlineRenderer
                              nodes={line}
                              binaries={binaries}
                              hyphens={false}
                              onOpenFootnote={onOpenFootnote}
                              onInternalLinkClick={onInternalLinkClick}
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {block.stanzas.map((stanza, sIdx) => (
                      <div key={sIdx} className="book-keep-together mb-4 last:mb-0">
                        {stanza.title && (
                          <div className="mb-1.5 text-center text-[0.92em] italic text-paper-muted">
                            {stanza.title.map((tLine, tIdx) => (
                              <div key={tIdx}>
                                <InlineRenderer
                                  nodes={tLine}
                                  binaries={binaries}
                                  hyphens={false}
                                  onOpenFootnote={onOpenFootnote}
                                  onInternalLinkClick={onInternalLinkClick}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        {stanza.verses.map((verse, vIdx) => (
                          <div key={vIdx} className="pl-4 -indent-4 italic leading-[1.64]">
                            <InlineRenderer
                              nodes={verse}
                              binaries={binaries}
                              hyphens={false}
                              highlights={blockHighlights}
                              onOpenFootnote={onOpenFootnote}
                              onInternalLinkClick={onInternalLinkClick}
                            />
                          </div>
                        ))}
                      </div>
                    ))}

                    {(block.authors.length > 0 || block.date) && (
                      <div className="mt-3 text-right text-[0.88em] text-paper-muted">
                        {block.authors.map((a, idx) => (
                          <div key={idx}>
                            <InlineRenderer
                              nodes={a}
                              binaries={binaries}
                              hyphens={false}
                              onOpenFootnote={onOpenFootnote}
                              onInternalLinkClick={onInternalLinkClick}
                            />
                          </div>
                        ))}
                        {block.date && <div className="italic">{block.date}</div>}
                      </div>
                    )}
                  </div>
                </div>
              );

            case 'cite':
              return (
                <blockquote
                  key={block.index}
                  {...commonAttrs}
                  className={`book-keep-together my-6 rounded-r-xl border-l-2 border-paper-accent/60 bg-paper-panel/65 px-5 py-3.5 text-[0.95em] italic leading-[1.66] ${
                    isPulsed ? 'book-search-target-pulse' : ''
                  }`}
                >
                  {block.paragraphs.map((p, pIdx) => (
                    <p key={pIdx} className="mb-2 last:mb-0">
                      <InlineRenderer
                        nodes={p}
                        binaries={binaries}
                        hyphens={hyphens}
                        highlights={blockHighlights}
                        onOpenFootnote={onOpenFootnote}
                        onInternalLinkClick={onInternalLinkClick}
                      />
                    </p>
                  ))}
                  {block.authors.map((a, aIdx) => (
                    <footer
                      key={aIdx}
                      className="mt-2 text-right text-[0.9em] not-italic text-paper-muted"
                    >
                      —{' '}
                      <InlineRenderer
                        nodes={a}
                        binaries={binaries}
                        hyphens={false}
                        onOpenFootnote={onOpenFootnote}
                        onInternalLinkClick={onInternalLinkClick}
                      />
                    </footer>
                  ))}
                </blockquote>
              );

            case 'empty-line':
              return (
                <div
                  key={block.index}
                  {...commonAttrs}
                  aria-hidden="true"
                  className="my-6 flex items-center justify-center gap-3 text-xs tracking-widest text-paper-muted/65 select-none"
                >
                  <span>·</span>
                  <span>·</span>
                  <span>·</span>
                </div>
              );

            case 'image': {
              const src = resolveBinary(binaries, block.imageId);
              if (!src) return null;
              const captionText = block.title || block.alt;
              return (
                <figure
                  key={block.index}
                  {...commonAttrs}
                  className="book-keep-together my-7 flex flex-col items-center"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenImage?.(src, captionText);
                    }}
                    aria-label={captionText ? `Увеличить иллюстрацию: ${captionText}` : 'Увеличить иллюстрацию'}
                    className="group relative overflow-hidden rounded-xl focus:outline-none"
                  >
                    <img
                      src={src}
                      alt={captionText || 'Иллюстрация'}
                      loading="lazy"
                      className="max-h-[54vh] max-w-full rounded-xl object-contain shadow-warm transition-transform duration-200 group-hover:scale-[1.015]"
                    />
                  </button>
                  {block.title && (
                    <figcaption className="mt-2.5 text-center font-sans text-xs text-paper-muted">
                      {block.title}
                    </figcaption>
                  )}
                </figure>
              );
            }

            case 'table':
              return (
                <div
                  key={block.index}
                  {...commonAttrs}
                  className="book-keep-together my-6 overflow-x-auto"
                >
                  <table className="w-full border-collapse text-[0.9em]">
                    <tbody>
                      {block.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-paper-border">
                          {row.cells.map((cell, cIdx) => {
                            const CellTag = cell.isHeader ? 'th' : 'td';
                            return (
                              <CellTag
                                key={cIdx}
                                colSpan={cell.colSpan}
                                rowSpan={cell.rowSpan}
                                className={`px-3 py-2 text-left ${
                                  cell.isHeader ? 'bg-paper-panel font-semibold' : ''
                                }`}
                              >
                                <InlineRenderer
                                  nodes={cell.content}
                                  binaries={binaries}
                                  hyphens={hyphens}
                                  onOpenFootnote={onOpenFootnote}
                                  onInternalLinkClick={onInternalLinkClick}
                                />
                              </CellTag>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );

            default:
              return null;
          }
        })}
      </>
    );
  }
);
BookBlocksRenderer.displayName = 'BookBlocksRenderer';
