import type {
  BrowserNeuralVoiceId,
  WorkerRequest,
  WorkerResponse,
} from '../workers/vitsWorker';
import { normalizeRussianForSpeech } from './ruSpeechNormalizer';

export type TtsEngineTier = 'silero-hd' | 'browser-vits';

export interface NeuralVoiceOption {
  id: string;
  tier: TtsEngineTier;
  backendSpeaker: string;
  name: string;
  subtitle: string;
  gender: 'female' | 'male';
}

export const SILERO_HD_VOICES: NeuralVoiceOption[] = [
  {
    id: 'silero:xenia',
    tier: 'silero-hd',
    backendSpeaker: 'xenia',
    name: 'Ксения HD',
    subtitle: 'Живой диктор · 48 кГц · авто-ударения',
    gender: 'female',
  },
  {
    id: 'silero:baya',
    tier: 'silero-hd',
    backendSpeaker: 'baya',
    name: 'Байя HD',
    subtitle: 'Мягкий вечерний тембр · 48 кГц',
    gender: 'female',
  },
  {
    id: 'silero:eugene',
    tier: 'silero-hd',
    backendSpeaker: 'eugene',
    name: 'Евгений HD',
    subtitle: 'Спокойный баритон · 48 кГц',
    gender: 'male',
  },
  {
    id: 'silero:aidar',
    tier: 'silero-hd',
    backendSpeaker: 'aidar',
    name: 'Айдар HD',
    subtitle: 'Чёткий мужской диктор · 48 кГц',
    gender: 'male',
  },
  {
    id: 'silero:kseniya',
    tier: 'silero-hd',
    backendSpeaker: 'kseniya',
    name: 'Алёна HD',
    subtitle: 'Классическая проза · 48 кГц',
    gender: 'female',
  },
];

export const BROWSER_NEURAL_VOICES: NeuralVoiceOption[] = [
  {
    id: 'vits:ru_RU-irina-medium',
    tier: 'browser-vits',
    backendSpeaker: 'ru_RU-irina-medium',
    name: 'Ирина Neural',
    subtitle: 'Встроен в браузер · мягкий голос (офлайн)',
    gender: 'female',
  },
  {
    id: 'vits:ru_RU-denis-medium',
    tier: 'browser-vits',
    backendSpeaker: 'ru_RU-denis-medium',
    name: 'Денис Neural',
    subtitle: 'Встроен в браузер · мужской голос (офлайн)',
    gender: 'male',
  },
];

const LOCAL_SILERO_BASE = 'http://127.0.0.1:5174';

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
 * Проверяет, запущен ли на ноутбуке локальный студийный офлайн-движок Silero v5 (48 кГц).
 */
export async function checkLocalSileroAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  // На внешнем HTTPS (например GitHub Pages) не стучимся в localhost, если браузер блокирует mixed content
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 900);
  try {
    const resp = await fetch(`${LOCAL_SILERO_BASE}/health`, {
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function getStoredBrowserVoices(): Promise<string[]> {
  try {
    const resp = await callWorker({ type: 'stored' });
    return resp.type === 'stored-result' ? resp.stored : [];
  } catch {
    return [];
  }
}

// Кэш сгенерированных WAV Blob в памяти (до 28 фраз), чтобы предзагрузка и перемотка назад работали мгновенно
const audioCache = new Map<string, Promise<Blob>>();
const MAX_AUDIO_CACHE = 28;

function trimCache() {
  while (audioCache.size > MAX_AUDIO_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
    else break;
  }
}

/**
 * Синтезирует фразу выбранным нейроголосом (Silero 48 кГц или встроенный браузерный VITS WASM)
 * с дедупликацией запросов и кэшированием для бесшовной предзагрузки следующего абзаца.
 */
export function synthesizeNeuralPhrase(
  rawText: string,
  voice: NeuralVoiceOption,
  onDownloadProgress?: (percent: number) => void
): Promise<Blob> {
  const normalized = normalizeRussianForSpeech(rawText);
  if (!normalized) {
    return Promise.reject(new Error('Пустая строка для озвучки'));
  }

  const cacheKey = `${voice.id}::${normalized}`;
  const cached = audioCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const job = (async () => {
    if (voice.tier === 'silero-hd') {
      const resp = await fetch(`${LOCAL_SILERO_BASE}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: normalized,
          voice: voice.backendSpeaker,
        }),
      });
      if (!resp.ok) {
        throw new Error('Локальный движок Silero HD временно недоступен');
      }
      return await resp.blob();
    }

    const wResp = await callWorker(
      {
        type: 'predict',
        voiceId: voice.backendSpeaker as BrowserNeuralVoiceId,
        text: normalized,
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
