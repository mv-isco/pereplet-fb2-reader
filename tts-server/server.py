#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Локальный офлайн-сервер студийной озвучки русских книг для читалки «Переплёт».
Использует нейромодель Silero TTS v5_ru (48 000 Гц) со встроенной расстановкой
русских ударений, буквы «ё», разрешением контекстных омографов и художественными паузами SSML.
Работает полностью без интернета на обычном процессоре ноутбука.
"""

import ctypes
import inspect
import io
import json
import os
import re
import sys
import threading
import urllib.request
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import torch

HOST = "127.0.0.1"
PORT = int(os.environ.get("PEREPLET_TTS_PORT", "5174"))
SAMPLE_RATE = 48000
MODEL_URL = "https://huggingface.co/Derur/silero-models/resolve/main/tts/ru/ru_v4/v4_ru.pt"
BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "models" / "silero_ru.pt"

VALID_SPEAKERS = {"xenia", "baya", "kseniya", "eugene", "aidar"}
MODEL_LOCK = threading.Lock()


def ensure_model_downloaded() -> Path:
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not MODEL_PATH.exists() or MODEL_PATH.stat().st_size < 10_000_000:
        print(f"[Переплёт TTS] Скачивание офлайн-модели Silero 48kHz в {MODEL_PATH}...", flush=True)
        req = urllib.request.Request(MODEL_URL, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as resp, open(MODEL_PATH, "wb") as out:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
    return MODEL_PATH


print("[Переплёт TTS] Инициализация студийной нейромодели Silero v5_ru (48 кГц)...", flush=True)
torch.set_num_threads(max(2, min(6, os.cpu_count() or 4)))
pkg_path = ensure_model_downloaded()
TTS_MODEL = torch.package.PackageImporter(str(pkg_path)).load_pickle("tts_models", "model")
TTS_MODEL.to(torch.device("cpu"))

APPLY_SIG = inspect.signature(TTS_MODEL.apply_tts).parameters
EXTRA_ACCENT_KWARGS = {}
for flag_name in ("put_accent", "put_yo", "put_stress_homo", "put_yo_homo"):
    if flag_name in APPLY_SIG:
        EXTRA_ACCENT_KWARGS[flag_name] = True


def text_to_literary_ssml(raw_text: str) -> str:
    """Превращает литературный абзац в аккуратный SSML с естественными паузами дыхания."""
    escaped = (
        raw_text.strip()
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )
    # Мягкие паузы на многоточиях, двоеточиях, точках с запятой и интонационных тире
    escaped = re.sub(r"\.{3}|…", '… <break time="280ms"/> ', escaped)
    escaped = re.sub(r"\s*,\s*—\s*", ', <break time="150ms"/> ', escaped)
    escaped = re.sub(r"\s+[—–]\s+", ' <break time="140ms"/> ', escaped)
    escaped = re.sub(r"([;:])\s+", r'\1 <break time="170ms"/> ', escaped)
    escaped = re.sub(r"([.!?]+)\s+", r'\1 <break time="240ms"/> ', escaped)
    escaped = re.sub(r"\s+", " ", escaped).strip()
    return f"<speak><p>{escaped}</p></speak>"


def tensor_to_wav_bytes(audio_tensor: torch.Tensor, sample_rate: int = SAMPLE_RATE) -> bytes:
    audio = audio_tensor.detach().cpu().clamp(-1.0, 1.0)
    n_samples = audio.shape[-1]

    # Короткий плавный fade-in / fade-out (12 мс), чтобы исключить щелчки на стыках фраз
    fade_len = min(int(sample_rate * 0.012), n_samples // 4)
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


def synthesize_wav(text: str, speaker: str) -> bytes:
    chosen_speaker = speaker if speaker in VALID_SPEAKERS else "xenia"
    ssml = text_to_literary_ssml(text)
    with MODEL_LOCK:
        try:
            audio = TTS_MODEL.apply_tts(
                ssml_text=ssml,
                speaker=chosen_speaker,
                sample_rate=SAMPLE_RATE,
                **EXTRA_ACCENT_KWARGS,
            )
        except Exception:
            audio = TTS_MODEL.apply_tts(
                text=text,
                speaker=chosen_speaker,
                sample_rate=SAMPLE_RATE,
                **EXTRA_ACCENT_KWARGS,
            )
    return tensor_to_wav_bytes(audio, SAMPLE_RATE)


# Прогрев модели для мгновенного первого отклика
try:
    _ = synthesize_wav("Тихий вечерний свет.", "xenia")
    print(f"[Переплёт TTS] Готово! Студийный сервер слушает http://{HOST}:{PORT}", flush=True)
except Exception as warm_err:
    print(f"[Переплёт TTS] Предупреждение при прогреве: {warm_err}", file=sys.stderr, flush=True)


class PerepletTtsHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return  # Не засоряем консоль лишними HTTP-логами на каждую фразу

    def _send_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/health"):
            payload = json.dumps(
                {
                    "ok": True,
                    "engine": "silero-v5-48khz",
                    "sampleRate": SAMPLE_RATE,
                    "voices": sorted(VALID_SPEAKERS),
                }
            ).encode("utf-8")
            self.send_response(200)
            self._send_cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        self.send_response(404)
        self._send_cors()
        self.end_headers()

    def do_POST(self):
        if not self.path.startswith("/tts"):
            self.send_response(404)
            self._send_cors()
            self.end_headers()
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            text = str(body.get("text", "")).strip()
            voice = str(body.get("voice", "xenia")).strip()
            if not text:
                raise ValueError("Empty text")

            wav_bytes = synthesize_wav(text, voice)
            self.send_response(200)
            self._send_cors()
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(wav_bytes)))
            self.end_headers()
            self.wfile.write(wav_bytes)
        except Exception as exc:
            err = json.dumps({"ok": False, "error": str(exc)}).encode("utf-8")
            self.send_response(500)
            self._send_cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), PerepletTtsHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
