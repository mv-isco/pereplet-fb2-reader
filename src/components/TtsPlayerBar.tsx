import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  Headphones,
  Loader2,
  Mic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Upload,
  X,
} from 'lucide-react';
import { BookBlock } from '../types/book';
import {
  BROWSER_NEURAL_VOICES,
  EDGE_NEURAL_VOICES,
  F5_GPU_VOICES,
  LocalTtsServerHealth,
  NeuralVoiceOption,
  buildCustomF5Voice,
  checkLocalTtsHealth,
  checkLocalVoiceStudioVoices,
  synthesizeNeuralPhrase,
  uploadCustomCloneVoice,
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

const RATES = [0.9, 1, 1.1, 1.25, 1.4, 1.65];
const VOICE_STORAGE_KEY = 'pereplet_preferred_neural_voice_v2';

export const TtsPlayerBar: React.FC<TtsPlayerBarProps> = ({
  blocks,
  startBlockIndex,
  onActiveBlockChange,
  onClose,
}) => {
  const [serverHealth, setServerHealth] = useState<LocalTtsServerHealth | null>(null);
  const [voiceStudioVoices, setVoiceStudioVoices] = useState<NeuralVoiceOption[]>([]);

  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Форма клонирования собственного голоса (.wav 4–12 сек)
  const [cloneFormOpen, setCloneFormOpen] = useState(false);
  const [cloneName, setCloneName] = useState('Любимый диктор');
  const [cloneRefText, setCloneRefText] = useState('');
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneUploading, setCloneUploading] = useState(false);

  // Проверяем локальный сервер (порт 5174) и опциональный VoiceStudio (порт 3900)
  useEffect(() => {
    let mounted = true;
    Promise.all([checkLocalTtsHealth(), checkLocalVoiceStudioVoices()]).then(
      ([health, vsList]) => {
        if (!mounted) return;
        setServerHealth(health);
        setVoiceStudioVoices(vsList);
      }
    );
    return () => {
      mounted = false;
    };
  }, []);

  const availableVoices = useMemo<NeuralVoiceOption[]>(() => {
    const list: NeuralVoiceOption[] = [];
    if (serverHealth?.available) {
      if (serverHealth.edgeAvailable) {
        list.push(...EDGE_NEURAL_VOICES);
      }
      if (serverHealth.gpuCloneAvailable) {
        if (serverHealth.customVoiceReady) {
          list.push(buildCustomF5Voice(serverHealth.customVoiceName));
        }
        list.push(...F5_GPU_VOICES);
      }
    }
    if (voiceStudioVoices.length > 0) {
      list.push(...voiceStudioVoices);
    }
    list.push(...BROWSER_NEURAL_VOICES);
    return list;
  }, [serverHealth, voiceStudioVoices]);

  const currentVoice = useMemo<NeuralVoiceOption>(() => {
    const matched = availableVoices.find((v) => v.id === selectedVoiceId);
    return matched || availableVoices[0];
  }, [availableVoices, selectedVoiceId]);

  // Нарезаем блоки книги под оптимальную длину выбранного движка (целые абзацы для Edge Neural!)
  const readableBlocks = useMemo(() => {
    const maxChars = currentVoice?.chunkMaxChars || 1100;
    const out: { index: number; sentences: string[] }[] = [];
    for (const b of blocks) {
      const norm = normalizeRussianForSpeech(b.plainText || '');
      if (!norm) continue;
      const sentences = splitIntoSpeechSentences(norm, maxChars);
      if (sentences.length > 0) {
        out.push({ index: b.index, sentences });
      }
    }
    return out;
  }, [blocks, currentVoice?.chunkMaxChars]);

  const [cursorPos, setCursorPos] = useState<number>(() => {
    const found = blocks.findIndex(
      (b) => b.index >= startBlockIndex && normalizeRussianForSpeech(b.plainText || '').length > 0
    );
    if (found < 0) return 0;
    const targetBlockIndex = blocks[found].index;
    const mapped = readableBlocks.findIndex((item) => item.index >= targetBlockIndex);
    return mapped >= 0 ? mapped : 0;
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

  const handleSelectVoice = (voiceId: string) => {
    setSelectedVoiceId(voiceId);
    setSentenceIdx(0);
    setVoiceMenuOpen(false);
    setCloneFormOpen(false);
    setErrorHint(null);
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, voiceId);
    } catch {
      // noop
    }
  };

  // Последовательная фоновая предзагрузка следующего абзаца (без параллельных залпов — 0 мс пауз на стыках)
  const prefetchUpcoming = useCallback(
    (pos: number, sIdx: number, voice: NeuralVoiceOption, token: number) => {
      const resolveItemAt = (
        basePos: number,
        baseSent: number
      ): { phrase: string; nextPos: number; nextSent: number } | null => {
        const item = readableBlocks[basePos];
        if (!item) return null;
        if (baseSent + 1 < item.sentences.length) {
          return {
            phrase: item.sentences[baseSent + 1],
            nextPos: basePos,
            nextSent: baseSent + 1,
          };
        }
        const nextBlock = readableBlocks[basePos + 1];
        if (nextBlock && nextBlock.sentences[0]) {
          return {
            phrase: nextBlock.sentences[0],
            nextPos: basePos + 1,
            nextSent: 0,
          };
        }
        return null;
      };

      const step1 = resolveItemAt(pos, sIdx);
      if (!step1) return;

      void synthesizeNeuralPhrase(step1.phrase, voice)
        .then(() => {
          if (playbackTokenRef.current !== token) return;
          const step2 = resolveItemAt(step1.nextPos, step1.nextSent);
          if (step2) {
            void synthesizeNeuralPhrase(step2.phrase, voice).catch(() => {});
          }
        })
        .catch(() => {});
    },
    [readableBlocks]
  );

  // Инициализация единого HTMLAudioElement с сохранением естественного тембра при ускорении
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

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = RATES[rateIdx];
    audio.preservesPitch = true;
  }, [rateIdx]);

  useEffect(() => {
    const currentItem = readableBlocks[cursorPos];
    if (currentItem) {
      onActiveBlockChange(currentItem.index);
    }
  }, [cursorPos, readableBlocks, onActiveBlockChange]);

  // Основной цикл синтеза и бесшовного воспроизведения
  useEffect(() => {
    if (serverHealth === null) return;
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

    const safeSentIdx =
      sentenceIdx < currentItem.sentences.length ? sentenceIdx : 0;
    const phrase = currentItem.sentences[safeSentIdx];
    if (!phrase) return;

    const token = ++playbackTokenRef.current;
    setIsSynthesizing(true);
    setErrorHint(null);

    synthesizeNeuralPhrase(phrase, currentVoice, (pct) => {
      if (playbackTokenRef.current === token) {
        setDownloadPct(pct);
      }
    })
      .then(async (audioBlob) => {
        if (playbackTokenRef.current !== token) return;
        setDownloadPct(null);
        setIsSynthesizing(false);

        // Сразу запускаем фоновую предзагрузку следующего абзаца
        prefetchUpcoming(cursorPos, safeSentIdx, currentVoice, token);

        if (activeObjUrlRef.current) {
          URL.revokeObjectURL(activeObjUrlRef.current);
        }
        const url = URL.createObjectURL(audioBlob);
        activeObjUrlRef.current = url;

        audio.src = url;
        audio.playbackRate = RATES[rateIdx];
        audio.preservesPitch = true;

        audio.onended = () => {
          if (playbackTokenRef.current !== token) return;
          if (safeSentIdx + 1 < currentItem.sentences.length) {
            setSentenceIdx(safeSentIdx + 1);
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
        setIsPlaying(false);
        setErrorHint(
          err instanceof Error
            ? `${err.message}. Проверьте подключение или выберите другой голос в списке.`
            : 'Не удалось синтезировать фрагмент. Попробуйте выбрать другой голос.'
        );
      });
  }, [
    serverHealth,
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
    setCursorPos((prev) =>
      Math.max(0, Math.min(readableBlocks.length - 1, prev + dir))
    );
    setIsPlaying(true);
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloneFile || !cloneRefText.trim()) {
      setErrorHint('Выберите WAV-файл (4–12 сек) и введите точную фразу, которая в нём звучит.');
      return;
    }
    setCloneUploading(true);
    setErrorHint(null);
    try {
      const res = await uploadCustomCloneVoice({
        name: cloneName,
        wavFile: cloneFile,
        refText: cloneRefText,
      });
      setServerHealth((prev) =>
        prev
          ? {
              ...prev,
              customVoiceReady: true,
              customVoiceName: res.voiceName,
            }
          : prev
      );
      handleSelectVoice('f5:custom');
    } catch (err) {
      setErrorHint(
        err instanceof Error ? err.message : 'Ошибка загрузки образца голоса'
      );
    } finally {
      setCloneUploading(false);
    }
  };

  const synthesizingLabel =
    currentVoice.tier === 'f5-gpu' && !serverHealth?.gpuModelReady
      ? 'Прогрев RTX GPU…'
      : downloadPct !== null
        ? `Кэш ${downloadPct}%…`
        : currentVoice.name;

  return (
    <div
      role="region"
      aria-label="Озвучка книги живым голосом"
      onClick={(e) => e.stopPropagation()}
      className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2"
    >
      {/* Меню выбора голоса и клонирования на GPU */}
      {voiceMenuOpen && (
        <div className="mb-2.5 w-[min(23rem,calc(100vw-1.5rem))] rounded-2xl bg-paper-elevated p-3 shadow-floating">
          <div className="mb-2.5 flex items-center justify-between px-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-paper-text">
              <Headphones className="h-3.5 w-3.5 text-paper-accent" />
              <span>Голос рассказчика</span>
            </span>
            <span className="text-[11px] text-paper-muted">
              {serverHealth?.gpuCloneAvailable
                ? 'Онлайн HD + RTX GPU'
                : serverHealth?.available
                  ? 'Онлайн HD'
                  : 'Офлайн в браузере'}
            </span>
          </div>

          {!cloneFormOpen ? (
            <>
              <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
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
                          <span className="truncate">{v.name}</span>
                          <span className="shrink-0 rounded-full bg-paper-panel px-2 py-0.5 text-[10px] font-medium text-paper-accent">
                            {v.badge}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-paper-muted">
                          {v.subtitle}
                        </div>
                      </div>
                      {active && (
                        <Check className="h-4 w-4 shrink-0 text-paper-accent" />
                      )}
                    </button>
                  );
                })}
              </div>

              {serverHealth?.gpuCloneAvailable && (
                <div className="mt-2.5 border-t border-paper-border pt-2.5">
                  <button
                    type="button"
                    onClick={() => setCloneFormOpen(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-paper-panel px-3 py-2 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
                  >
                    <Mic className="h-3.5 w-3.5 text-paper-accent" />
                    <span>Клонировать свой голос (.wav на RTX GPU)</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleCloneSubmit} className="space-y-2.5 px-1 pt-1">
              <div>
                <label
                  htmlFor="clone-voice-name"
                  className="mb-1 block text-[11px] font-medium text-paper-muted"
                >
                  Имя диктора
                </label>
                <input
                  id="clone-voice-name"
                  type="text"
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  className="w-full rounded-xl border border-paper-borderStrong bg-paper-panel px-3 py-1.5 text-xs text-paper-text focus:border-paper-accent focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="clone-wav-input"
                  className="mb-1 block text-[11px] font-medium text-paper-muted"
                >
                  Чистая запись речи (.wav, 4–12 секунд)
                </label>
                <label
                  htmlFor="clone-wav-input"
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-paper-borderStrong bg-paper-panel px-3 py-2 text-xs text-paper-text transition-colors hover:bg-paper-hover"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0 text-paper-accent" />
                  <span className="truncate">
                    {cloneFile ? cloneFile.name : 'Выбрать WAV-образец…'}
                  </span>
                </label>
                <input
                  id="clone-wav-input"
                  type="file"
                  accept=".wav,audio/wav"
                  onChange={(e) => setCloneFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </div>

              <div>
                <label
                  htmlFor="clone-ref-text"
                  className="mb-1 block text-[11px] font-medium text-paper-muted"
                >
                  Точный текст, произнесённый в этом файле
                </label>
                <textarea
                  id="clone-ref-text"
                  rows={2}
                  required
                  placeholder="Напишите дословно фразу из выбранного аудиофайла…"
                  value={cloneRefText}
                  onChange={(e) => setCloneRefText(e.target.value)}
                  className="w-full resize-none rounded-xl border border-paper-borderStrong bg-paper-panel px-3 py-1.5 text-xs text-paper-text placeholder:text-paper-muted focus:border-paper-accent focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCloneFormOpen(false)}
                  className="rounded-xl px-3 py-1.5 text-xs font-medium text-paper-muted hover:bg-paper-panel hover:text-paper-text"
                >
                  Назад
                </button>
                <button
                  type="submit"
                  disabled={cloneUploading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-paper-accent px-3.5 py-1.5 text-xs font-medium text-paper-accentText disabled:opacity-60"
                >
                  {cloneUploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Сохранить голос</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Сообщение об ошибке и способе восстановления */}
      {errorHint && (
        <div className="mb-2 max-w-sm rounded-2xl bg-paper-elevated px-3.5 py-2.5 text-xs text-paper-text shadow-warm">
          {errorHint}
        </div>
      )}

      {/* Основной пульт аудиокниги */}
      <div className="flex max-w-[calc(100vw-1.25rem)] items-center gap-1.5 rounded-full bg-paper-elevated px-3 py-2 shadow-floating sm:gap-2">
        <Headphones className="ml-1 hidden h-4 w-4 shrink-0 text-paper-accent sm:block" />

        <button
          type="button"
          onClick={() => stepParagraph(-1)}
          aria-label="Предыдущий абзац"
          title="Предыдущий абзац"
          className="flex h-9 w-9 items-center justify-center rounded-full text-paper-text transition-colors hover:bg-paper-hover"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          aria-label={isPlaying ? 'Пауза озвучки' : 'Продолжить озвучку'}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-paper-accent text-paper-accentText transition-transform active:scale-95"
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
          className="flex h-9 w-9 items-center justify-center rounded-full text-paper-text transition-colors hover:bg-paper-hover"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setVoiceMenuOpen((o) => !o)}
          aria-expanded={voiceMenuOpen}
          title="Выбрать живой голос диктора"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-paper-panel px-3.5 py-1.5 text-xs font-medium text-paper-text transition-colors hover:bg-paper-hover"
        >
          <span className="max-w-[8rem] truncate sm:max-w-[10.5rem]">
            {isSynthesizing &&
            currentVoice.tier === 'f5-gpu' &&
            !serverHealth?.gpuModelReady
              ? 'Загрузка GPU-диктора…'
              : synthesizingLabel}
          </span>
          <ChevronUp
            className={`h-3.5 w-3.5 text-paper-muted transition-transform ${
              voiceMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => setRateIdx((i) => (i + 1) % RATES.length)}
          title="Скорость чтения вслух"
          aria-label={`Скорость озвучки ${RATES[rateIdx]}x`}
          className="min-h-[36px] rounded-full bg-paper-panel px-3 text-xs font-semibold tabular-nums text-paper-text transition-colors hover:bg-paper-hover"
        >
          {RATES[rateIdx]}×
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть плеер озвучки"
          title="Закрыть плеер озвучки"
          className="flex h-9 w-9 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
