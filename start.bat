@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" /b powershell -NoProfile -Command "Start-Sleep -Milliseconds 700; Start-Process 'http://127.0.0.1:4173'"
node server.cjs
