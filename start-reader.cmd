@echo off
cd /d "%~dp0"
if exist "tts-server\.venv\Scripts\pythonw.exe" (
  start "" /B "tts-server\.venv\Scripts\python.exe" "tts-server\server.py"
)
if not exist "dist\index.html" (
  call npm run build
)
start "" "http://localhost:5173"
call npx vite preview --port 5173 --strictPort
