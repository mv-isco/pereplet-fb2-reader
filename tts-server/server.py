#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Гибридный аудиосервер живой русской озвучки для читалки «Переплёт» (порт 5174):
1. Онлайн HD (Edge Neural Cloud): Дмитрий, Светлана и мультиязычные голоса —
   чтение целых абзацев единым живым дыханием без искусственных SSML-разрывов и без лимитов.
2. Локальный RTX GPU (F5-TTS Russian v2 + RUAccent): диффузионное клонирование живых
   студийных дикторов на видеокарте NVIDIA (CUDA FP16) с авто-расстановкой русских ударений
   и поддержкой загрузки собственного WAV-образца (4–12 сек).
"""

import asyncio
import base64
import ctypes
import io
import json
import os
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
VOICES_DIR = BASE_DIR / "voices"
HF_CACHE_DIR = MODELS_DIR / "hf_cache"

MODELS_DIR.mkdir(parents=True, exist_ok=True)
VOICES_DIR.mkdir(parents=True, exist_ok=True)
HF_CACHE_DIR.mkdir(parents=True, exist_ok=True)

os.environ.setdefault("HF_HOME", str(HF_CACHE_DIR))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import edge_tts
import torch

HOST = "127.0.0.1"
PORT = int(os.environ.get("PEREPLET_TTS_PORT", "5174"))

# ── Эталонные живые голоса для F5-TTS Russian ────────────────────────────
BUILTIN_GPU_VOICES: Dict[str, Dict[str, str]] = {
    "baritone": {
        "wav": str(VOICES_DIR / "baritone.wav"),
        "ref_text": (
            "Беспощадный дар наблюдательности вооружает писателя сильным биноклем. "
            "Малое он различает до подробностей, большое не заслоняет его горизонтов."
        ),
    },
    "storyteller": {
        "wav": str(VOICES_DIR / "storyteller.wav"),
        "ref_text": (
            "Здравствуйте. Вас приветствует Ольга из технической поддержки компании "
            "Доставка в один клик. Чем я могу вам помочь?"
        ),
    },
}

CUSTOM_WAV_PATH = VOICES_DIR / "custom_narrator.wav"
CUSTOM_META_PATH = VOICES_DIR / "custom_narrator.json"

VALID_EDGE_VOICES = {
    "ru-RU-DmitryNeural",
    "ru-RU-SvetlanaNeural",
    "en-US-AndrewMultilingualNeural",
    "en-US-AvaMultilingualNeural",
    "en-US-EmmaMultilingualNeural",
    "en-US-BrianMultilingualNeural",
}

EDGE_LOCK = threading.Lock()
GPU_LOCK = threading.Lock()


def check_f5_dependencies() -> bool:
    try:
        import types

        sys.modules.setdefault("wandb", types.ModuleType("wandb"))
        dummy_trainer = types.ModuleType("f5_tts.model.trainer")
        setattr(dummy_trainer, "Trainer", None)
        sys.modules.setdefault("f5_tts.model.trainer", dummy_trainer)

        import f5_tts.model.cfm  # noqa: F401
        import ruaccent  # noqa: F401
        import soundfile  # noqa: F401
        import vocos  # noqa: F401

        return True
    except Exception:
        return False


HAS_F5_PACKAGES = check_f5_dependencies()
HAS_CUDA = torch.cuda.is_available()
GPU_DEVICE_NAME: Optional[str] = torch.cuda.get_device_name(0) if HAS_CUDA else None


def get_custom_voice_meta() -> Optional[Dict[str, str]]:
    if not CUSTOM_WAV_PATH.is_file() or not CUSTOM_META_PATH.is_file():
        return None
    try:
        meta = json.loads(CUSTOM_META_PATH.read_text(encoding="utf-8"))
        ref_text = str(meta.get("refText", "")).strip()
        name = str(meta.get("name", "Мой диктор")).strip() or "Мой диктор"
        if not ref_text:
            return None
        return {"name": name, "wav": str(CUSTOM_WAV_PATH), "ref_text": ref_text}
    except Exception:
        return None


# ── 1. Движок Edge Neural HD (гладкое чтение целыми абзацами) ─────────────
async def _edge_stream_mp3(text: str, voice: str, rate: str = "-5%") -> bytes:
    import socket
    import aiohttp

    connector = aiohttp.TCPConnector(family=socket.AF_INET)
    try:
        communicate = edge_tts.Communicate(
            text=text,
            voice=voice,
            rate=rate,
            connector=connector,
            connect_timeout=8,
            max_retries=3,
            retry_delay=0.8,
        )
        buf = bytearray()
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio":
                buf.extend(chunk["data"])
        if not buf:
            raise RuntimeError("Пустой аудиопоток от облачного синтезатора")
        return bytes(buf)
    finally:
        await connector.close()


def synthesize_edge_mp3(text: str, voice: str) -> bytes:
    chosen = voice if voice in VALID_EDGE_VOICES else "ru-RU-DmitryNeural"
    last_err: Optional[Exception] = None
    with EDGE_LOCK:
        for attempt in range(3):
            try:
                loop = asyncio.new_event_loop()
                try:
                    return loop.run_until_complete(_edge_stream_mp3(text, chosen, rate="-5%"))
                finally:
                    loop.close()
            except Exception as exc:
                last_err = exc
                time.sleep(0.75 * (attempt + 1))
    raise RuntimeError(f"Облачный синтез Edge Neural не ответил: {last_err}")


# ── 2. Локальный GPU-движок F5-TTS Russian v2 + RUAccent (CUDA FP16) ──────
TARGET_SR = 24000
N_MEL = 100
HOP_LENGTH = 256
WIN_LENGTH = 1024
N_FFT = 1024
TARGET_RMS = 0.1
MODEL_REPO = "Misha24-10/F5-TTS_RUSSIAN"
MODEL_CKPT_FILE = "F5TTS_v1_Base_v2/model_last_inference.safetensors"
MODEL_VOCAB_FILE = "F5TTS_v1_Base/vocab.txt"
MODEL_CFG = dict(dim=1024, depth=22, heads=16, ff_mult=2, text_dim=512, conv_layers=4)

_F5_STATE: Dict[str, Any] = {
    "ready": False,
    "device": None,
    "model": None,
    "vocoder": None,
    "accentizer": None,
    "ref_cache": {},
}


def _ensure_f5_loaded() -> None:
    if _F5_STATE["ready"]:
        return
    if not HAS_F5_PACKAGES:
        raise RuntimeError("Пакеты F5-TTS / RUAccent не установлены в окружении сервера")

    from f5_tts.model import CFM, DiT
    from f5_tts.model.utils import get_tokenizer
    from huggingface_hub import hf_hub_download
    from ruaccent import RUAccent
    from safetensors.torch import load_file
    from vocos import Vocos
    from vocos.feature_extractors import EncodecFeatures

    device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")
    print(f"[Переплёт GPU TTS] Загрузка F5-TTS Russian v2 + RUAccent на {device}...", flush=True)

    ckpt_path = hf_hub_download(repo_id=MODEL_REPO, filename=MODEL_CKPT_FILE, cache_dir=str(HF_CACHE_DIR))
    vocab_path = hf_hub_download(repo_id=MODEL_REPO, filename=MODEL_VOCAB_FILE, cache_dir=str(HF_CACHE_DIR))

    vocos_cfg = hf_hub_download(repo_id="charactr/vocos-mel-24khz", filename="config.yaml", cache_dir=str(HF_CACHE_DIR))
    vocos_bin = hf_hub_download(
        repo_id="charactr/vocos-mel-24khz", filename="pytorch_model.bin", cache_dir=str(HF_CACHE_DIR)
    )

    vocoder = Vocos.from_hparams(vocos_cfg)
    vocos_sd = torch.load(vocos_bin, map_location="cpu", weights_only=True)
    if isinstance(vocoder.feature_extractor, EncodecFeatures):
        encodec_params = {
            "feature_extractor.encodec." + k: v
            for k, v in vocoder.feature_extractor.encodec.state_dict().items()
        }
        vocos_sd.update(encodec_params)
    vocoder.load_state_dict(vocos_sd)
    vocoder = vocoder.eval().to(device)

    vocab_char_map, vocab_size = get_tokenizer(vocab_path, "custom")
    model = CFM(
        transformer=DiT(**MODEL_CFG, text_num_embeds=vocab_size, mel_dim=N_MEL),
        mel_spec_kwargs=dict(
            n_fft=N_FFT,
            hop_length=HOP_LENGTH,
            win_length=WIN_LENGTH,
            n_mel_channels=N_MEL,
            target_sample_rate=TARGET_SR,
            mel_spec_type="vocos",
        ),
        odeint_kwargs=dict(method="euler"),
        vocab_char_map=vocab_char_map,
    )
    dtype = torch.float16 if device.type == "cuda" else torch.float32
    model = model.to(dtype)

    raw_sd = load_file(ckpt_path, device=str(device))
    clean_sd = {
        k.replace("ema_model.", ""): v
        for k, v in raw_sd.items()
        if k
        not in (
            "initted",
            "step",
            "mel_spec.mel_stft.mel_scale.fb",
            "mel_spec.mel_stft.spectrogram.window",
        )
    }
    model.load_state_dict(clean_sd)
    del raw_sd, clean_sd
    if device.type == "cuda":
        torch.cuda.empty_cache()
    model = model.eval().to(device)

    accentizer = RUAccent()
    accentizer.load(omograph_model_size="turbo3.1", use_dictionary=True, tiny_mode=False, workdir=str(MODELS_DIR / "ruaccent"))

    _F5_STATE["device"] = device
    _F5_STATE["model"] = model
    _F5_STATE["vocoder"] = vocoder
    _F5_STATE["accentizer"] = accentizer
    _F5_STATE["ready"] = True
    print("[Переплёт GPU TTS] F5-TTS Russian v2 + RUAccent готовы к работе!", flush=True)


def _accentize_russian(text: str) -> str:
    clean = text.strip()
    if not clean or "+" in clean:
        return clean
    accentizer = _F5_STATE["accentizer"]
    try:
        return accentizer.process_all(clean)
    except Exception:
        return clean


def _load_and_prepare_reference(voice_key: str) -> Tuple[torch.Tensor, float, str]:
    cache: Dict[str, Tuple[torch.Tensor, float, str]] = _F5_STATE["ref_cache"]
    if voice_key in cache:
        return cache[voice_key]

    import soundfile as sf
    import torchaudio.functional as AF

    if voice_key == "custom":
        custom_meta = get_custom_voice_meta()
        if not custom_meta:
            raise ValueError("Пользовательский образец голоса ещё не загружен")
        wav_path = custom_meta["wav"]
        raw_ref_text = custom_meta["ref_text"]
    else:
        entry = BUILTIN_GPU_VOICES.get(voice_key) or BUILTIN_GPU_VOICES["baritone"]
        wav_path = entry["wav"]
        raw_ref_text = entry["ref_text"]

    data, sr = sf.read(wav_path, dtype="float32", always_2d=True)
    mono = torch.from_numpy(data.mean(axis=1)).unsqueeze(0)  # [1, T]

    if sr != TARGET_SR:
        mono = AF.resample(mono, orig_freq=sr, new_freq=TARGET_SR)

    # Мягкая обрезка тишины по краям и ограничение длины референса до 10.5 сек
    abs_wave = mono.abs().squeeze(0)
    non_silent = torch.nonzero(abs_wave > 0.008, as_tuple=False)
    if non_silent.numel() > 0:
        start_i = max(0, int(non_silent[0].item()) - int(0.05 * TARGET_SR))
        end_i = min(mono.shape[-1], int(non_silent[-1].item()) + int(0.08 * TARGET_SR))
        mono = mono[:, start_i:end_i]

    max_samples = int(10.5 * TARGET_SR)
    if mono.shape[-1] > max_samples:
        mono = mono[:, :max_samples]

    # Короткая пауза 50 мс в конце референса для чистого разделения с генерируемой фразой
    silence_tail = torch.zeros((1, int(0.05 * TARGET_SR)), dtype=torch.float32)
    mono = torch.cat([mono, silence_tail], dim=-1)

    rms = float(torch.sqrt(torch.mean(torch.square(mono))).item())
    if 1e-6 < rms < TARGET_RMS:
        mono = mono * (TARGET_RMS / rms)

    accented_ref = _accentize_russian(raw_ref_text)
    if not accented_ref.endswith(". "):
        accented_ref = accented_ref.rstrip(". ") + ". "

    device = _F5_STATE["device"]
    cond_tensor = mono.to(device)
    result = (cond_tensor, rms, accented_ref)
    cache[voice_key] = result
    return result


def tensor_to_wav_bytes(audio_tensor: torch.Tensor, sample_rate: int = TARGET_SR) -> bytes:
    audio = audio_tensor.detach().cpu().float().flatten()
    peak = float(audio.abs().max().item()) if audio.numel() > 0 else 0.0
    if peak > 0.97:
        audio = audio * (0.97 / peak)
    audio = audio.clamp(-1.0, 1.0)

    n_samples = audio.shape[-1]
    fade_len = min(int(sample_rate * 0.015), n_samples // 6)
    if fade_len > 1:
        ramp = torch.linspace(0.0, 1.0, fade_len)
        audio[:fade_len] *= ramp
        audio[-fade_len:] *= ramp.flip(0)

    pcm16 = (audio * 32767.0).to(torch.int16).contiguous()
    pcm_bytes = ctypes.string_at(pcm16.data_ptr(), pcm16.numel() * 2)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def synthesize_f5_gpu_wav(text: str, voice_key: str) -> bytes:
    from f5_tts.model.utils import convert_char_to_pinyin

    with GPU_LOCK:
        _ensure_f5_loaded()
        cond_audio, rms, accented_ref = _load_and_prepare_reference(voice_key)
        accented_gen = _accentize_russian(text)
        if not accented_gen.endswith((".", "!", "?", "…")):
            accented_gen += "."

        model = _F5_STATE["model"]
        vocoder = _F5_STATE["vocoder"]

        ref_frames = cond_audio.shape[-1] // HOP_LENGTH
        ref_bytes = max(1, len(accented_ref.encode("utf-8")))
        gen_bytes = max(1, len(accented_gen.encode("utf-8")))
        local_speed = 0.95 if gen_bytes >= 16 else 0.5
        duration = ref_frames + int((ref_frames / ref_bytes) * gen_bytes / local_speed) + 10

        final_text_list = convert_char_to_pinyin([accented_ref + accented_gen])

        with torch.inference_mode():
            generated, _ = model.sample(
                cond=cond_audio,
                text=final_text_list,
                duration=duration,
                steps=32,
                cfg_strength=2.0,
                sway_sampling_coef=-1.0,
            )
            generated = generated.to(torch.float32)[:, ref_frames:, :].permute(0, 2, 1)
            wave_out = vocoder.decode(generated).squeeze()
            if 1e-6 < rms < TARGET_RMS:
                wave_out = wave_out * (rms / TARGET_RMS)

        return tensor_to_wav_bytes(wave_out, TARGET_SR)


def save_custom_clone_voice(name: str, audio_b64: str, ref_text: str) -> str:
    import soundfile as sf
    import torchaudio.functional as AF

    raw_bytes = base64.b64decode(audio_b64)
    data, sr = sf.read(io.BytesIO(raw_bytes), dtype="float32", always_2d=True)
    mono = torch.from_numpy(data.mean(axis=1)).unsqueeze(0)
    if sr != TARGET_SR:
        mono = AF.resample(mono, orig_freq=sr, new_freq=TARGET_SR)

    dur_sec = mono.shape[-1] / TARGET_SR
    if dur_sec < 2.0:
        raise ValueError("Запись слишком короткая (нужно минимум 3–4 секунды чистой речи)")
    if dur_sec > 12.0:
        mono = mono[:, : int(11.5 * TARGET_SR)]

    wav_bytes = tensor_to_wav_bytes(mono.squeeze(0), TARGET_SR)
    CUSTOM_WAV_PATH.write_bytes(wav_bytes)
    clean_name = name.strip() or "Мой диктор"
    CUSTOM_META_PATH.write_text(
        json.dumps({"name": clean_name, "refText": ref_text.strip()}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    _F5_STATE["ref_cache"].pop("custom", None)
    return clean_name


class PerepletTtsHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def _send_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, status: int, data: Dict[str, Any]):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            gpu_status = (
                f"{GPU_DEVICE_NAME} — {'модель прогрета и готова' if _F5_STATE['ready'] else 'прогревается…'}"
                if (HAS_F5_PACKAGES and HAS_CUDA)
                else "не активна"
            )
            html = f"""<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Переплёт TTS — Аудиосервер активен</title>
  <style>
    body {{
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #F6F1E7; color: #2C241E;
      font-family: "Golos Text", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }}
    .card {{
      max-width: 460px; margin: 24px; padding: 28px 32px; border-radius: 20px;
      background: #ECE4D5; box-shadow: 0 18px 42px rgba(44, 36, 30, 0.10);
    }}
    h1 {{ margin: 0 0 10px; font-size: 20px; }}
    p {{ margin: 8px 0; font-size: 14px; line-height: 1.55; color: #5C4F42; }}
    .ok {{ color: #2C241E; font-weight: 600; }}
    a.btn {{
      display: inline-block; margin-top: 18px; padding: 11px 20px; border-radius: 999px;
      background: #B05A36; color: #FAF6F0; text-decoration: none; font-size: 14px; font-weight: 600;
    }}
    a.btn:hover {{ opacity: 0.92; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>Аудиосервер «Переплёт TTS» работает</h1>
    <p>Онлайн-голоса <b>Edge Neural HD</b> (Дмитрий, Светлана): <span class="ok">Подключены</span></p>
    <p>Локальный GPU-движок <b>F5-TTS + RUAccent</b>: <span class="ok">{gpu_status}</span></p>
    <p>Сама читалка книг открывается на порту <b>5173</b>:</p>
    <a class="btn" href="http://localhost:5173/">Открыть читалку «Переплёт» →</a>
  </div>
</body>
</html>""".encode("utf-8")
            self.send_response(200)
            self._send_cors()
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        if self.path.startswith("/health"):
            custom_meta = get_custom_voice_meta()
            self._send_json(
                200,
                {
                    "ok": True,
                    "edgeAvailable": True,
                    "gpuCloneAvailable": bool(HAS_F5_PACKAGES and HAS_CUDA),
                    "gpuDeviceName": GPU_DEVICE_NAME,
                    "gpuModelReady": bool(_F5_STATE["ready"]),
                    "customVoiceReady": custom_meta is not None,
                    "customVoiceName": custom_meta["name"] if custom_meta else None,
                },
            )
            return

        self.send_response(404)
        self._send_cors()
        self.end_headers()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"Некорректный JSON: {exc}"})
            return

        if self.path.startswith("/voices/custom"):
            try:
                name = str(body.get("name", "Мой диктор"))
                audio_b64 = str(body.get("audioBase64", ""))
                ref_text = str(body.get("refText", "")).strip()
                if not audio_b64 or not ref_text:
                    raise ValueError("Укажите WAV-файл и точный текст фразы")
                saved_name = save_custom_clone_voice(name, audio_b64, ref_text)
                self._send_json(200, {"ok": True, "voiceName": saved_name})
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            return

        if self.path.startswith("/tts"):
            try:
                text = str(body.get("text", "")).strip()
                engine = str(body.get("engine", "edge")).strip()
                voice = str(body.get("voice", "ru-RU-DmitryNeural")).strip()
                if not text:
                    raise ValueError("Пустой текст для синтеза")

                if engine == "f5-gpu":
                    audio_bytes = synthesize_f5_gpu_wav(text, voice)
                    mime = "audio/wav"
                else:
                    audio_bytes = synthesize_edge_mp3(text, voice)
                    mime = "audio/mpeg"

                self.send_response(200)
                self._send_cors()
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(audio_bytes)))
                self.end_headers()
                self.wfile.write(audio_bytes)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self.send_response(404)
        self._send_cors()
        self.end_headers()


def _background_gpu_warmup() -> None:
    if not (HAS_F5_PACKAGES and HAS_CUDA):
        return
    try:
        with GPU_LOCK:
            _ensure_f5_loaded()
            _load_and_prepare_reference("baritone")
    except Exception as warm_exc:
        print(f"[Переплёт GPU TTS] Фоновый прогрев пропущен: {warm_exc}", file=sys.stderr, flush=True)


if __name__ == "__main__":
    print(
        f"[Переплёт TTS] Сервер живой озвучки запущен: http://{HOST}:{PORT} "
        f"(Edge Neural HD: ON | CUDA GPU: {GPU_DEVICE_NAME or 'OFF'})",
        flush=True,
    )
    threading.Thread(target=_background_gpu_warmup, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), PerepletTtsHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
