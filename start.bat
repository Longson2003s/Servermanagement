@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Dang khoi dong Phan mem Quan ly Phong Server...
node --no-warnings server.js
pause
