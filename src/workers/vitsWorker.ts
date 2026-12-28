import * as vits from '@diffusionstudio/vits-web';

export type BrowserNeuralVoiceId = 'ru_RU-irina-medium' | 'ru_RU-denis-medium';

export type WorkerRequest =
  | { id: number; type: 'stored' }
  | { id: number; type: 'download'; voiceId: BrowserNeuralVoiceId }
  | { id: number; type: 'predict'; voiceId: BrowserNeuralVoiceId; text: string };

export type WorkerResponse =
  | { id: number; type: 'stored-result'; stored: string[] }
  | { id: number; type: 'progress'; voiceId: string; percent: number }
  | { id: number; type: 'download-done'; voiceId: string }
  | { id: number; type: 'audio'; wavBlob: Blob }
  | { id: number; type: 'error'; message: string };

// Очередь запросов внутри воркера, чтобы две генерации ONNX/WASM не конфликтовали по памяти
let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  queue = queue
    .then(async () => {
      try {
        if (msg.type === 'stored') {
          const list = await vits.stored();
          const resp: WorkerResponse = { id: msg.id, type: 'stored-result', stored: list };
          self.postMessage(resp);
          return;
        }

        if (msg.type === 'download') {
          await vits.download(msg.voiceId, (prog) => {
            if (prog.total > 0) {
              const percent = Math.min(99, Math.round((prog.loaded * 100) / prog.total));
              const pResp: WorkerResponse = {
                id: msg.id,
                type: 'progress',
                voiceId: msg.voiceId,
                percent,
              };
              self.postMessage(pResp);
            }
          });
          const doneResp: WorkerResponse = {
            id: msg.id,
            type: 'download-done',
            voiceId: msg.voiceId,
          };
          self.postMessage(doneResp);
          return;
        }

        if (msg.type === 'predict') {
          const blob = await vits.predict(
            {
              text: msg.text,
              voiceId: msg.voiceId,
            },
            (prog) => {
              if (prog.total > 0) {
                const percent = Math.min(99, Math.round((prog.loaded * 100) / prog.total));
                const pResp: WorkerResponse = {
                  id: msg.id,
                  type: 'progress',
                  voiceId: msg.voiceId,
                  percent,
                };
                self.postMessage(pResp);
              }
            }
          );
          const audioResp: WorkerResponse = { id: msg.id, type: 'audio', wavBlob: blob };
          self.postMessage(audioResp);
        }
      } catch (err) {
        const errResp: WorkerResponse = {
          id: msg.id,
          type: 'error',
          message: err instanceof Error ? err.message : 'Ошибка браузерного нейросинтеза',
        };
        self.postMessage(errResp);
      }
    })
    .catch(() => {});
};
