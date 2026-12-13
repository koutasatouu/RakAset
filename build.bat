@echo off
setlocal
cd /d "%~dp0"
title Building RakAset

where node >nul 2>nul || (
    echo Node.js was not found. Install the LTS version from https://nodejs.org and run this again.
    pause & exit /b 1
)

echo.
echo [1/3] Installing Electron (first time downloads about 140 MB)...
call npm install || goto :fail
node "node_modules\electron\install.js" || goto :fail
if not exist "node_modules\electron\dist\electron.exe" (
    echo Electron was not unpacked completely. Delete the node_modules folder and run this again.
    goto :fail
)

echo.
echo [2/3] Building the app into dist\RakAset ...
set "OUT=dist\RakAset"
tasklist /fi "imagename eq RakAset.exe" 2>nul | "%SystemRoot%\System32\find.exe" /i "RakAset.exe" >nul && (
    echo RakAset is running. Close it, then run this again.
    goto :fail
)
if exist "%OUT%" rmdir /s /q "%OUT%" || goto :fail
robocopy "node_modules\electron\dist" "%OUT%" /e /nfl /ndl /njh /njs >nul
if errorlevel 8 goto :fail
robocopy "src" "%OUT%\resources\app\src" /e /nfl /ndl /njh /njs >nul
if errorlevel 8 goto :fail
robocopy "assets" "%OUT%\resources\app\assets" /e /nfl /ndl /njh /njs >nul
if errorlevel 8 goto :fail
copy /y "package.json" "%OUT%\resources\app\" >nul || goto :fail
copy /y "LICENSE" "%OUT%\LICENSE-RakAset.txt" >nul || goto :fail
ren "%OUT%\electron.exe" "RakAset.exe" || goto :fail

if defined RAKASET_NO_SHORTCUT exit /b 0

echo.
echo [3/3] Creating Start Menu and Desktop shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0create_shortcut.ps1" ^
    -Target "%~dp0%OUT%\RakAset.exe" || goto :fail

echo.
echo ============================================================
echo  Done!  Starting RakAset...
echo ============================================================
start "" "%OUT%\RakAset.exe"
exit /b 0

:fail
echo.
echo Build failed - scroll up to see the error.
pause
exit /b 1
