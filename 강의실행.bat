@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Please install Node.js and try again.
  pause
  exit /b 1
)

node scripts\serve.mjs --path=/lecture.html %*
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to start the lecture server.
  pause
)
