@echo off
title Actualizar Mero Parche
cd /d "%~dp0"
echo Bajando la version nueva...
rem npm reescribe este archivo solo; si queda cambiado, git pull se niega a bajar la version nueva.
git checkout -- package-lock.json
git pull --ff-only
if errorlevel 1 (
  echo.
  echo NO SE ACTUALIZO: git pull no pudo bajar los cambios. Toma foto de esta ventana.
  pause
  exit /b 1
)
node "arranque\actualizar.mjs"
pause
