@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
where py >nul 2>nul
if errorlevel 1 (
  python -B run.py %*
) else (
  py -3 -B run.py %*
)
if errorlevel 1 pause
