@echo off
title Mero Parche
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Falta instalar Node.js en este PC.
  pause
  exit /b 1
)
node "arranque\abrir.mjs"
if errorlevel 1 pause
