@echo off
title Crear acceso directo de Mero Parche
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Mero Parche.lnk')); $s.TargetPath=(Join-Path (Get-Location) 'Abrir Mero Parche.bat'); $s.WorkingDirectory=(Get-Location).Path; $s.WindowStyle=7; $s.IconLocation=(Join-Path (Get-Location) 'arranque\meroparche.ico'); $s.Save()"
if errorlevel 1 (
  echo No se pudo crear. Toma foto de esta ventana.
) else (
  echo LISTO: quedo "Mero Parche" en el escritorio.
)
pause
