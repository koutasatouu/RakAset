@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
    echo Node.js was not found. Install the LTS version from https://nodejs.org and run this again.
    pause & exit /b 1
)
if not exist "node_modules\electron\dist\electron.exe" call npm install && node "node_modules\electron\install.js" || (pause & exit /b 1)
if not exist "node_modules\electron\dist\electron.exe" (
    echo Electron was not unpacked completely. Delete the node_modules folder and run this again.
    pause & exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" .
