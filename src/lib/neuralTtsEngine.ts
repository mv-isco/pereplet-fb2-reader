import type {
  BrowserNeuralVoiceId,
  WorkerRequest,
  WorkerResponse,
} from '../workers/vitsWorker';
import { normalizeRussianForSpeech } from './ruSpeechNormalizer';

export type TtsEngineTier =
  | 'edge-neural'
  | 'f5-gpu'
  | 'voicestudio-local'
  | 'browser-vits';

export interface NeuralVoiceOption {
  id: string;
  tier: TtsEngineTier;
  backendSpeaker: string;
  name: string;
  subtitle: string;
  badge: string;
  gender: 'female' | 'male';
  /** Максимальная длина чанка: для гладких онлайн-нейросетей читаем весь абзац целиком */
  chunkMaxChars: number;
}

export interface LocalTtsServerHealth {
  available: boolean;
  edgeAvailable: boolean;
  gpuCloneAvailable: boolean;
  gpuDeviceName: string | null;
  gpuModelReady: boolean;
  customVoiceReady: boolean;
  customVoiceName: string | null;
}

export const EDGE_NEURAL_VOICES: NeuralVoiceOption[] = [
  {
    id: 'edge:ru-RU-DmitryNeural',
    tier: 'edge-neural',
    backendSpeaker: 'ru-RU-DmitryNeural',
    name: 'Дмитрий Neural',
    subtitle: 'Бархатный мужской баритон · плавная книжная дикция',
    badge: 'Онлайн HD',
    gender: 'male',
    chunkMaxChars: 1200,
  },
  {
    id: 'edge:ru-RU-SvetlanaNeural',
    tier: 'edge-neural',
    backendSpeaker: 'ru-RU-SvetlanaNeural',
    name: 'Светлана Neural',
    subtitle: 'Мягкий и чистый женский голос · естественная интонация',
    badge: 'Онлайн HD',
    gender: 'female',
    chunkMaxChars: 1200,
  },
  {
    id: 'edge:en-US-AndrewMultilingualNeural',
    tier: 'edge-neural',
    backendSpeaker: 'en-US-AndrewMultilingualNeural',
    name: 'Андрей Мультиязычный',
    subtitle: 'Тёплый камерный рассказчик · русский + английские цитаты',
    badge: 'Онлайн HD',
    gender: 'male',
    chunkMaxChars: 1200,
  },
  {
    id: 'edge:en-US-AvaMultilingualNeural',
    tier: 'edge-neural',
    backendSpeaker: 'en-US-AvaMultilingualNeural',
    name: 'Ава Мультиязычная',
    subtitle: 'Живой мягкий тембр · русский + иностранные вставки',
    badge: 'Онлайн HD',
    gender: 'female',
    chunkMaxChars: 1200,
  },
  {
    id: 'edge:en-US-EmmaMultilingualNeural',
    tier: 'edge-neural',
    backendSpeaker: 'en-US-EmmaMultilingualNeural',
    name: 'Эмма Мультиязычная',
    subtitle: 'Выразительное художественное чтение · романы и эссе',
    badge: 'Онлайн HD',
    gender: 'female',
    chunkMaxChars: 1200,
  },
  {
    id: 'edge:en-US-BrianMultilingualNeural',
    tier: 'edge-neural',
    backendSpeaker: 'en-US-BrianMultilingualNeural',
    name: 'Брайан Мультиязычный',
    subtitle: 'Спокойный ровный тембр · нон-фикшн и статьи',
    badge: 'Онлайн HD',
    gender: 'male',
    chunkMaxChars: 1200,
  },
];

export const F5_GPU_VOICES: NeuralVoiceOption[] = [
  {
    id: 'f5:baritone',
    tier: 'f5-gpu',
    backendSpeaker: 'baritone',
    name: 'Рассказчик RTX',
    subtitle: 'Клон живого диктора · F5-TTS + RUAccent (офлайн на GPU)',
    badge: 'RTX GPU',
    gender: 'male',
    chunkMaxChars: 250,
  },
  {
    id: 'f5:storyteller',
    tier: 'f5-gpu',
    backendSpeaker: 'storyteller',
    name: 'Рассказчица RTX',
    subtitle: 'Тёплый живой голос · F5-TTS + RUAccent (офлайн на GPU)',
    badge: 'RTX GPU',
    gender: 'female',
    chunkMaxChars: 250,
  },
];

export function buildCustomF5Voice(customName?: string | null): NeuralVoiceOption {
  return {
    id: 'f5:custom',
    tier: 'f5-gpu',
    backendSpeaker: 'custom',
    name: customName ? `${customName} (Клон)` : 'Свой диктор (Клон)',
    subtitle: 'Ваш клонированный WAV-голос · F5-TTS + RUAccent на GPU',
    badge: 'Клон GPU',
    gender: 'male',
    chunkMaxChars: 250,
  };
}

export const BROWSER_NEURAL_VOICES: NeuralVoiceOption[] = [
  {
    id: 'vits:ru_RU-irina-medium',
    tier: 'browser-vits',
    backendSpeaker: 'ru_RU-irina-medium',
    name: 'Ирина (Офлайн-резерв)',
    subtitle: 'Лёгкий встроенный в браузер голос без сервера',
    badge: 'Браузер',
    gender: 'female',
    chunkMaxChars: 300,
  },
  {
    id: 'vits:ru_RU-denis-medium',
    tier: 'browser-vits',
    backendSpeaker: 'ru_RU-denis-medium',
    name: 'Денис (Офлайн-резерв)',
    subtitle: 'Лёгкий встроенный в браузер мужской голос',
    badge: 'Браузер',
    gender: 'male',
    chunkMaxChars: 300,
  },
];

const LOCAL_TTS_BASE = 'http://127.0.0.1:5174';
const VOICESTUDIO_ELEVEN_BASE = 'http://127.0.0.1:3900/elevenlabs';

let workerInstance: Worker | null = null;
let reqIdCounter = 1;
const pendingWorkerReqs = new Map<
  number,
  {
    resolve: (val: WorkerResponse) => void;
    reject: (err: Error) => void;
    onProgress?: (pct: number) => void;
  }
>();

function getVitsWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL('../workers/vitsWorker.ts', import.meta.url),
      { type: 'module' }
    );
    workerInstance.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const entry = pendingWorkerReqs.get(msg.id);
      if (!entry) return;

      if (msg.type === 'progress') {
        entry.onProgress?.(msg.percent);
        return;
      }

      pendingWorkerReqs.delete(msg.id);
      if (msg.type === 'error') {
        entry.reject(new Error(msg.message));
      } else {
        entry.resolve(msg);
      }
    };
  }
  return workerInstance;
}

function callWorker(
  payload:
    | { type: 'stored' }
    | { type: 'download'; voiceId: BrowserNeuralVoiceId }
    | { type: 'predict'; voiceId: BrowserNeuralVoiceId; text: string },
  onProgress?: (pct: number) => void
): Promise<WorkerResponse> {
  const worker = getVitsWorker();
  const id = reqIdCounter++;
  return new Promise((resolve, reject) => {
    pendingWorkerReqs.set(id, { resolve, reject, onProgress });
    const req = { ...payload, id } as WorkerRequest;
    worker.postMessage(req);
  });
}

/**
 * Проверяет локальный аудиосервер «Переплёт TTS» (порт 5174):
 * поддержку гладких облачных голосов Edge Neural и локального GPU-клонирования на RTX.
 */
export async function checkLocalTtsHealth(): Promise<LocalTtsServerHealth> {
  const fallback: LocalTtsServerHealth = {
    available: false,
    edgeAvailable: false,
    gpuCloneAvailable: false,
    gpuDeviceName: null,
    gpuModelReady: false,
    customVoiceReady: false,
    customVoiceName: null,
  };
  if (typeof window === 'undefined') return fallback;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1100);
  try {
    const resp = await fetch(`${LOCAL_TTS_BASE}/health`, {
      signal: controller.signal,
    });
    if (!resp.ok) return fallback;
    const data = (await resp.json()) as Partial<LocalTtsServerHealth> & {
      ok?: boolean;
      engine?: string;
    };
    if (!data.ok) return fallback;
    return {
      available: true,
      edgeAvailable: data.edgeAvailable ?? true,
      gpuCloneAvailable: Boolean(data.gpuCloneAvailable),
      gpuDeviceName: data.gpuDeviceName ?? null,
      gpuModelReady: Boolean(data.gpuModelReady),
      customVoiceReady: Boolean(data.customVoiceReady),
      customVoiceName: data.customVoiceName ?? null,
    };
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Автообнаружение запущенного рядом приложения VoiceStudio (порт 3900, ElevenLabs-совместимый API).
 */
export async function checkLocalVoiceStudioVoices(): Promise<NeuralVoiceOption[]> {
  if (typeof window === 'undefined') return [];
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 650);
  try {
    const resp = await fetch(`${VOICESTUDIO_ELEVEN_BASE}/v1/voices`, {
      signal: controller.signal,
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      voices?: Array<{ voice_id: string; name: string }>;
    };
    if (!Array.isArray(data.voices) || data.voices.length === 0) return [];
    return data.voices.slice(0, 12).map((v) => ({
      id: `voicestudio:${v.voice_id}`,
      tier: 'voicestudio-local',
      backendSpeaker: v.voice_id,
      name: `${v.name}`,
      subtitle: 'Локальный профиль из приложения VoiceStudio (:3900)',
      badge: 'VoiceStudio',
      gender: 'male',
      chunkMaxChars: 600,
    }));
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Загружает пользовательский образец голоса (.wav, 4–12 сек + текст расшифровки)
 * для локального GPU-клонирования F5-TTS Russian.
 */
export async function uploadCustomCloneVoice(params: {
  name: string;
  wavFile: File;
  refText: string;
}): Promise<{ ok: boolean; voiceName: string }> {
  const arrayBuf = await params.wavFile.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const audioBase64 = btoa(binary);

  const resp = await fetch(`${LOCAL_TTS_BASE}/voices/custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: params.name.trim() || 'Мой диктор',
      audioBase64,
      refText: params.refText.trim(),
    }),
  });
  const payload = (await resp.json()) as {
    ok?: boolean;
    voiceName?: string;
    error?: string;
  };
  if (!resp.ok || !payload.ok) {
    throw new Error(payload.error || 'Не удалось сохранить образец голоса');
  }
  audioCache.clear();
  return { ok: true, voiceName: payload.voiceName || params.name };
}

// Кэш сгенерированных аудио-фрагментов в памяти (до 32 блоков) для нулевой задержки между абзацами
const audioCache = new Map<string, Promise<Blob>>();
const MAX_AUDIO_CACHE = 32;

function trimCache() {
  while (audioCache.size > MAX_AUDIO_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
    else break;
  }
}

/**
 * Синтезирует абзац или смысловую фразу выбранным нейроголосом
 * (Edge Neural HD, локальный GPU-клон F5-TTS + RUAccent, VoiceStudio :3900 или резервный VITS WASM).
 */
export function synthesizeNeuralPhrase(
  normalizedText: string,
  voice: NeuralVoiceOption,
  onDownloadProgress?: (percent: number) => void
): Promise<Blob> {
  const clean = normalizeRussianForSpeech(normalizedText);
  if (!clean) {
    return Promise.reject(new Error('Пустой фрагмент текста для озвучки'));
  }

  const cacheKey = `${voice.id}::${clean}`;
  const cached = audioCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const job = (async () => {
    if (voice.tier === 'edge-neural' || voice.tier === 'f5-gpu') {
      const resp = await fetch(`${LOCAL_TTS_BASE}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engine: voice.tier === 'edge-neural' ? 'edge' : 'f5-gpu',
          voice: voice.backendSpeaker,
          text: clean,
        }),
      });
      if (!resp.ok) {
        let msg = 'Аудиосервер временно недоступен';
        try {
          const errData = (await resp.json()) as { error?: string };
          if (errData.error) msg = errData.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      return await resp.blob();
    }

    if (voice.tier === 'voicestudio-local') {
      const resp = await fetch(
        `${VOICESTUDIO_ELEVEN_BASE}/v1/text-to-speech/${encodeURIComponent(
          voice.backendSpeaker
        )}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            model_id: 'eleven_multilingual_v2',
            language_code: 'ru',
          }),
        }
      );
      if (!resp.ok) {
        throw new Error('Локальный сервер VoiceStudio (:3900) не ответил');
      }
      return await resp.blob();
    }

    const wResp = await callWorker(
      {
        type: 'predict',
        voiceId: voice.backendSpeaker as BrowserNeuralVoiceId,
        text: clean,
      },
      onDownloadProgress
    );
    if (wResp.type !== 'audio') {
      throw new Error('Не удалось синтезировать аудио в браузере');
    }
    return wResp.wavBlob;
  })().catch((err) => {
    audioCache.delete(cacheKey);
    throw err;
  });

  trimCache();
  audioCache.set(cacheKey, job);
  return job;
}
