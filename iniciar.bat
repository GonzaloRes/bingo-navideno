@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Bingo Navideño - Servidor
if not exist "node_modules" (
  echo Instalando lo necesario la primera vez...
  call npm.cmd install
)
echo.
echo  🎄 BINGO NAVIDEÑO 🎄
echo  Abre el panel del anfitrión en:  http://localhost:3000/admin
echo  La familia escanea el QR de ese panel desde sus móviles (misma WiFi).
echo  No cierres esta ventana mientras jugáis.
echo.
node server.js
pause
