import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, Volume2, X } from 'lucide-react';
import { BookBlock } from '../types/book';
import { stripSoftHyphens } from '../lib/ruHyphenator';

interface TtsPlayerBarProps {
  blocks: BookBlock[];
  startBlockIndex: number;
  lang?: string;
  onActiveBlockChange: (blockIndex: number) => void;
  onClose: () => void;
}

const RATES = [0.85, 1, 1.25, 1.5, 1.8];

export const TtsPlayerBar: React.FC<TtsPlayerBarProps> = ({
  blocks,
  startBlockIndex,
  lang = 'ru',
  onActiveBlockChange,
  onClose,
}) => {
  const supported =
    typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  const readableIndices = useMemo(
    () =>
      blocks
        .filter((b) => stripSoftHyphens(b.plainText || '').trim().length > 1)
        .map((b) => b.index),
    [blocks]
  );

  const [activeBlockIdx, setActiveBlockIdx] = useState<number>(() => {
    const next = readableIndices.find((idx) => idx >= startBlockIndex);
    return next ?? readableIndices[0] ?? 0;
  });
  const [isPlaying, setIsPlaying] = useState(true);
  const [rateIdx, setRateIdx] = useState(1); // 1.0x
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');

  const utteranceIdRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    if (!supported) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const targetPrefix = (lang || 'ru').slice(0, 2).toLowerCase();
      const matching = all.filter((v) => v.lang.toLowerCase().startsWith(targetPrefix));
      const list = matching.length > 0 ? matching : all;
      setVoices(list);
      if (list.length > 0 && !selectedVoiceUri) {
        setSelectedVoiceUri(list[0].voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [supported, lang, selectedVoiceUri]);

  const speakBlock = useCallback(
    (blockIdx: number, rate: number, voiceUri: string) => {
      if (!supported) return;
      window.speechSynthesis.cancel();
      const block = blocks[blockIdx];
      if (!block) return;

      const cleanText = stripSoftHyphens(block.plainText || '').trim();
      if (!cleanText) return;

      const currentToken = ++utteranceIdRef.current;
      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = lang === 'en' ? 'en-US' : 'ru-RU';
      utter.rate = rate;

      const matchedVoice = voices.find((v) => v.voiceURI === voiceUri);
      if (matchedVoice) {
        utter.voice = matchedVoice;
      }

      utter.onend = () => {
        if (utteranceIdRef.current !== currentToken || !isPlayingRef.current) return;
        const pos = readableIndices.indexOf(blockIdx);
        if (pos !== -1 && pos < readableIndices.length - 1) {
          const nextBlock = readableIndices[pos + 1];
          setActiveBlockIdx(nextBlock);
          onActiveBlockChange(nextBlock);
        } else {
          setIsPlaying(false);
        }
      };

      utter.onerror = () => {
        if (utteranceIdRef.current === currentToken) {
          setIsPlaying(false);
        }
      };

      window.speechSynthesis.speak(utter);
    },
    [supported, blocks, lang, voices, readableIndices, onActiveBlockChange]
  );

  useEffect(() => {
    if (!supported) return;
    onActiveBlockChange(activeBlockIdx);
    if (isPlaying) {
      speakBlock(activeBlockIdx, RATES[rateIdx], selectedVoiceUri);
    } else {
      utteranceIdRef.current += 1;
      window.speechSynthesis.cancel();
    }
  }, [supported, activeBlockIdx, isPlaying, rateIdx, selectedVoiceUri, speakBlock, onActiveBlockChange]);

  useEffect(() => {
    return () => {
      utteranceIdRef.current += 1;
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  const stepParagraph = (dir: -1 | 1) => {
    const pos = readableIndices.indexOf(activeBlockIdx);
    if (pos === -1) return;
    const nextPos = Math.max(0, Math.min(readableIndices.length - 1, pos + dir));
    setActiveBlockIdx(readableIndices[nextPos]);
  };

  if (!supported) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-paper-borderStrong bg-paper-elevated px-4 py-2.5 text-xs text-paper-text shadow-floating"
      >
        <span>В этом браузере синтез речи недоступен.</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть панель озвучки"
          className="rounded-lg p-1 text-paper-muted hover:text-paper-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Озвучка книги вслух"
      onClick={(e) => e.stopPropagation()}
      className="fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-paper-borderStrong bg-paper-elevated px-3 py-2 shadow-floating sm:gap-2"
    >
      <Volume2 className="hidden h-4 w-4 shrink-0 text-paper-accent sm:block" />

      <button
        type="button"
        onClick={() => stepParagraph(-1)}
        aria-label="Предыдущий абзац"
        title="Предыдущий абзац"
        className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-text transition-colors hover:bg-paper-hover"
      >
        <SkipBack className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => setIsPlaying((p) => !p)}
        aria-label={isPlaying ? 'Пауза озвучки' : 'Продолжить озвучку'}
        className="flex h-9 w-9 items-center justify-center rounded-xl bg-paper-accent text-paper-accentText shadow-warm transition-transform active:scale-95"
      >
        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>

      <button
        type="button"
        onClick={() => stepParagraph(1)}
        aria-label="Следующий абзац"
        title="Следующий абзац"
        className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-text transition-colors hover:bg-paper-hover"
      >
        <SkipForward className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => setRateIdx((i) => (i + 1) % RATES.length)}
        title="Скорость чтения вслух"
        aria-label={`Скорость озвучки ${RATES[rateIdx]}x`}
        className="min-h-[36px] rounded-xl bg-paper-panel px-2.5 text-xs font-semibold tabular-nums text-paper-text hover:bg-paper-hover"
      >
        {RATES[rateIdx]}×
      </button>

      {voices.length > 1 && (
        <button
          type="button"
          onClick={() => {
            const cur = voices.findIndex((v) => v.voiceURI === selectedVoiceUri);
            const next = voices[(cur + 1) % voices.length];
            if (next) setSelectedVoiceUri(next.voiceURI);
          }}
          title="Сменить голос диктора"
          className="hidden max-w-[9rem] truncate rounded-xl bg-paper-panel px-2.5 py-1.5 text-[11px] text-paper-muted hover:text-paper-text md:block"
        >
          {voices.find((v) => v.voiceURI === selectedVoiceUri)?.name.replace(/Microsoft |Google /g, '') ||
            'Голос'}
        </button>
      )}

      <button
        type="button"
        onClick={onClose}
        aria-label="Остановить озвучку"
        title="Остановить озвучку"
        className="flex h-9 w-9 items-center justify-center rounded-xl text-paper-muted hover:bg-paper-hover hover:text-paper-text"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
