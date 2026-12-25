@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
where py >nul 2>nul
if errorlevel 1 (
  python -B history.py
) else (
  py -3 -B history.py
)
if errorlevel 1 pause
