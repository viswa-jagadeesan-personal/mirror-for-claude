@echo off
rem Mirror for Claude: double-click to take it out again (Windows).
title Mirror for Claude: remove
cd /d "%~dp0"
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" "%~dp0setup.js" --uninstall %*
echo.
pause
