@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "PORT=8251"
set "URL=http://127.0.0.1:%PORT%"

where python >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo Starting static preview server at %URL% ...
    start "MayCAD Static Preview" /min python -m http.server -d frontend %PORT%
    powershell -NoProfile -Command "Start-Sleep -Milliseconds 600"
    start "" "%URL%"
    echo Preview opened in browser. Close the minimized server window to stop.
    exit /b 0
)

where py >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo Starting static preview server at %URL% ...
    start "MayCAD Static Preview" /min py -m http.server -d frontend %PORT%
    powershell -NoProfile -Command "Start-Sleep -Milliseconds 600"
    start "" "%URL%"
    echo Preview opened in browser. Close the minimized server window to stop.
    exit /b 0
)

echo [INFO] Python was not found in PATH.
echo Please start the static server using one of the following methods:
echo   1. Node.js:  npx serve frontend -p %PORT%
echo   2. VS Code:  Install "Live Server" extension, right-click frontend/index.html -^> Open with Live Server
echo.
pause
exit /b 1
