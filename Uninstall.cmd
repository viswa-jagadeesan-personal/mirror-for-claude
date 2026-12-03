@echo off
rem Mirror for Claude: double-click to take it out again (Windows).
title Mirror for Claude: remove
cd /d "%~dp0"
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" -v >nul 2>nul
if not errorlevel 1 goto run
echo.
echo   Node.js is not found, so nothing could be taken out.
echo   Install Node.js from https://nodejs.org (or put it back), then double-click Uninstall.cmd again.
echo.
pause
exit /b 1
:run
"%NODE%" "%~dp0setup.js" --uninstall %*
echo.
pause
