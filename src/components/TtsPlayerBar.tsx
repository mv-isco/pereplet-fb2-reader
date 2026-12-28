import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { BookBlock } from '../types/book';
import {
  BROWSER_NEURAL_VOICES,
  NeuralVoiceOption,
  SILERO_HD_VOICES,
  checkLocalSileroAvailable,
  synthesizeNeuralPhrase,
} from '../lib/neuralTtsEngine';
import {
  normalizeRussianForSpeech,
  splitIntoSpeechSentences,
} from '../lib/ruSpeechNormalizer';

interface TtsPlayerBarProps {
  blocks: BookBlock[];
  startBlockIndex: number;
  lang?: string;
  onActiveBlockChange: (blockIndex: number) => void;
  onClose: () => void;
}

const RATES = [0.9, 1, 1.15, 1.3, 1.5, 1.75];
const VOICE_STORAGE_KEY = 'pereplet_preferred_neural_voice_v1';

export const TtsPlayerBar: React.FC<TtsPlayerBarProps> = ({
  blocks,
  startBlockIndex,
  onActiveBlockChange,
  onClose,
}) => {
  const readableBlocks = useMemo(() => {
    const out: { index: number; sentences: string[] }[] = [];
    for (const b of blocks) {
      const norm = normalizeRussianForSpeech(b.plainText || '');
      const sentences = splitIntoSpeechSentences(norm);
      if (sentences.length > 0) {
        out.push({ index: b.index, sentences });
      }
    }
    return out;
  }, [blocks]);

  const [sileroReady, setSileroReady] = useState<boolean | null>(null);
  const availableVoices = useMemo<NeuralVoiceOption[]>(
    () =>
      sileroReady
        ? [...SILERO_HD_VOICES, ...BROWSER_NEURAL_VOICES]
        : BROWSER_NEURAL_VOICES,
    [sileroReady]
  );

  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [cursorPos, setCursorPos] = useState<number>(() => {
    const found = readableBlocks.findIndex((item) => item.index >= startBlockIndex);
    return found >= 0 ? found : 0;
  });
  const [sentenceIdx, setSentenceIdx] = useState(0);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [rateIdx, setRateIdx] = useState(1); // 1.0x
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [errorHint, setErrorHint] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjUrlRef = useRef<string | null>(null);
  const playbackTokenRef = useRef(0);

  // Определяем доступность локального студийного сервера Silero HD (48 кГц)
  useEffect(() => {
    let mounted = true;
    checkLocalSileroAvailable().then((ok) => {
      if (!mounted) return;
      setSileroReady(ok);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const currentVoice = useMemo<NeuralVoiceOption>(() => {
    const matched = availableVoices.find((v) => v.id === selectedVoiceId);
    if (matched) return matched;
    return availableVoices[0];
  }, [availableVoices, selectedVoiceId]);

  const handleSelectVoice = (voiceId: string) => {
    setSelectedVoiceId(voiceId);
    setVoiceMenuOpen(false);
    setErrorHint(null);
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, voiceId);
    } catch {
      // noop
    }
  };

  // Предварительный фоновый синтез следующей фразы и следующего абзаца (0 мс пауз между фразами!)
  const prefetchUpcoming = useCallback(
    (pos: number, sIdx: number, voice: NeuralVoiceOption) => {
      const currentItem = readableBlocks[pos];
      if (!currentItem) return;

      if (sIdx + 1 < currentItem.sentences.length) {
        void synthesizeNeuralPhrase(currentItem.sentences[sIdx + 1], voice).catch(() => {});
      } else if (pos + 1 < readableBlocks.length) {
        const nextItem = readableBlocks[pos + 1];
        if (nextItem && nextItem.sentences[0]) {
          void synthesizeNeuralPhrase(nextItem.sentences[0], voice).catch(() => {});
        }
      }
    },
    [readableBlocks]
  );

  // Создаём единый HTMLAudioElement с сохранением естественного тембра при ускорении (preservesPitch)
  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;
    return () => {
      playbackTokenRef.current += 1;
      audio.pause();
      audio.src = '';
      if (activeObjUrlRef.current) {
        URL.revokeObjectURL(activeObjUrlRef.current);
        activeObjUrlRef.current = null;
      }
    };
  }, []);

  // Обновление скорости на лету без перезапуска фразы
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = RATES[rateIdx];
    audio.preservesPitch = true;
  }, [rateIdx]);

  // Уведомляем читалку о смене озвучиваемого абзаца (для подсветки и автоперелистывания)
  useEffect(() => {
    const currentItem = readableBlocks[cursorPos];
    if (currentItem) {
      onActiveBlockChange(currentItem.index);
    }
  }, [cursorPos, readableBlocks, onActiveBlockChange]);

  // Основной цикл нейросинтеза и воспроизведения
  useEffect(() => {
    if (sileroReady === null) return;
    const audio = audioRef.current;
    if (!audio) return;

    if (!isPlaying) {
      playbackTokenRef.current += 1;
      audio.pause();
      setIsSynthesizing(false);
      return;
    }

    const currentItem = readableBlocks[cursorPos];
    if (!currentItem) {
      setIsPlaying(false);
      return;
    }

    const phrase = currentItem.sentences[sentenceIdx] ?? currentItem.sentences[0];
    if (!phrase) return;

    const token = ++playbackTokenRef.current;
    setIsSynthesizing(true);
    setErrorHint(null);

    synthesizeNeuralPhrase(phrase, currentVoice, (pct) => {
      if (playbackTokenRef.current === token) {
        setDownloadPct(pct);
      }
    })
      .then(async (wavBlob) => {
        if (playbackTokenRef.current !== token) return;
        setDownloadPct(null);
        setIsSynthesizing(false);

        // Запускаем фоновую предгенерацию следующей фразы, пока звучит текущая
        prefetchUpcoming(cursorPos, sentenceIdx, currentVoice);

        if (activeObjUrlRef.current) {
          URL.revokeObjectURL(activeObjUrlRef.current);
        }
        const url = URL.createObjectURL(wavBlob);
        activeObjUrlRef.current = url;

        audio.src = url;
        audio.playbackRate = RATES[rateIdx];
        audio.preservesPitch = true;

        audio.onended = () => {
          if (playbackTokenRef.current !== token) return;
          if (sentenceIdx + 1 < currentItem.sentences.length) {
            setSentenceIdx((s) => s + 1);
          } else if (cursorPos + 1 < readableBlocks.length) {
            setSentenceIdx(0);
            setCursorPos((p) => p + 1);
          } else {
            setIsPlaying(false);
          }
        };

        await audio.play();
      })
      .catch((err) => {
        if (playbackTokenRef.current !== token) return;
        setDownloadPct(null);
        setIsSynthesizing(false);

        // Если локальный Silero был остановлен во время чтения — бесшовно переключаемся на встроенную Ирину Neural
        if (currentVoice.tier === 'silero-hd') {
          setSileroReady(false);
          setSelectedVoiceId(BROWSER_NEURAL_VOICES[0].id);
          return;
        }

        setIsPlaying(false);
        setErrorHint(
          err instanceof Error
            ? err.message
            : 'Для первой загрузки нейроголоса в кэш браузера требуется интернет.'
        );
      });
  }, [
    sileroReady,
    isPlaying,
    cursorPos,
    sentenceIdx,
    currentVoice,
    readableBlocks,
    prefetchUpcoming,
    rateIdx,
  ]);

  const stepParagraph = (dir: -1 | 1) => {
    setSentenceIdx(0);
    setCursorPos((prev) => Math.max(0, Math.min(readableBlocks.length - 1, prev + dir)));
    setIsPlaying(true);
  };

  return (
    <div
      role="region"
      aria-label="Нейросетевая озвучка книги"
      onClick={(e) => e.stopPropagation()}
      className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2"
    >
      {/* Выпадающее меню выбора живого нейроголоса */}
      {voiceMenuOpen && (
        <div className="mb-2.5 w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl border border-paper-borderStrong bg-paper-elevated p-2.5 shadow-floating">
          <div className="mb-2 flex items-center justify-between px-2 pt-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-paper-text">
              <Sparkles className="h-3.5 w-3.5 text-paper-accent" />
              <span>Офлайн-нейроголоса</span>
            </span>
            <span className="text-[10px] text-paper-muted">
              {sileroReady ? '48 кГц HD + Браузер' : 'Встроенные в браузер'}
            </span>
          </div>

          <div className="max-h-64 space-y-1 overflow-y-auto">
            {availableVoices.map((v) => {
              const active = v.id === currentVoice.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleSelectVoice(v.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                    active
                      ? 'bg-paper-accentSoft text-paper-text'
                      : 'text-paper-text hover:bg-paper-panel'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>{v.name}</span>
                      {v.tier === 'silero-hd' && (
                        <span className="rounded bg-paper-accent/15 px-1.5 py-0.2 text-[10px] font-medium text-paper-accent">
                          48 кГц
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-paper-muted">
                      {v.subtitle}
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0 text-paper-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Подсказка об ошибке (если нет сети при самой первой загрузке WASM-модели) */}
      {errorHint && (
        <div className="mb-2 max-w-sm rounded-xl border border-paper-accent/40 bg-paper-elevated px-3.5 py-2 text-xs text-paper-text shadow-warm">
          {errorHint}
        </div>
      )}

      {/* Основная панель управления аудиокнигой */}
      <div className="flex max-w-[calc(100vw-1.25rem)] items-center gap-1.5 rounded-2xl border border-paper-borderStrong bg-paper-elevated px-3 py-2 shadow-floating sm:gap-2">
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
          {isSynthesizing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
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

        {/* Кнопка выбора живого голоса диктора */}
        <button
          type="button"
          onClick={() => setVoiceMenuOpen((o) => !o)}
          aria-expanded={voiceMenuOpen}
          title="Выбрать нейроголос диктора"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-paper-panel px-3 py-1.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
        >
          <span className="max-w-[7.5rem] truncate sm:max-w-[9.5rem]">
            {downloadPct !== null
              ? `Кэш голоса ${downloadPct}%…`
              : currentVoice.name}
          </span>
          <ChevronUp
            className={`h-3.5 w-3.5 text-paper-muted transition-transform ${
              voiceMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Темп речи с сохранением естественного тона голоса (preservesPitch) */}
        <button
          type="button"
          onClick={() => setRateIdx((i) => (i + 1) % RATES.length)}
          title="Скорость чтения вслух"
          aria-label={`Скорость озвучки ${RATES[rateIdx]}x`}
          className="min-h-[36px] rounded-xl bg-paper-panel px-2.5 text-xs font-semibold tabular-nums text-paper-text hover:bg-paper-hover"
        >
          {RATES[rateIdx]}×
        </button>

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
    </div>
  );
};
