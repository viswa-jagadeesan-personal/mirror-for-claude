@echo off
rem Mirror for Claude: double-click to set it up (Windows).
title Mirror for Claude setup
cd /d "%~dp0"
rem Opened straight from inside the zip, Windows unpacks only this one file.
if exist "%~dp0setup.js" goto unzipped
echo.
echo   Please unzip first: right-click mirror-for-claude.zip, choose "Extract All",
echo   then double-click Install.cmd inside the unzipped folder.
echo.
pause
exit /b 1
:unzipped
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" -v >nul 2>nul
if not errorlevel 1 goto run
echo.
echo   Mirror for Claude needs Node.js (free, from nodejs.org).
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /c YN /m "  Install Node.js now"
if errorlevel 2 goto manual
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%NODE%" goto run
:manual
echo   Opening the Node.js download page. Install it, then double-click Install.cmd again.
start "" "https://nodejs.org/en/download"
pause
exit /b 1
:run
"%NODE%" "%~dp0setup.js" %*
echo.
pause
