@echo off
title Mr. Jade AI - Local Server Installer
echo ============================================
echo   Mr. Jade AI - Local Server Installer
echo ============================================
echo.

cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed on this PC!
    echo Please download and install Node.js LTS from https://nodejs.org/
    pause
    exit /b 1
)

if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [OK] Created .env from .env.example. Please add your API keys in .env!
    )
)

if not exist "node_modules" (
    echo [1/3] Installing dependencies...
    call npm install --omit=dev
) else (
    echo [1/3] Dependencies already installed.
)

echo [2/3] Configuring Windows Auto-Start on Boot...
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%STARTUP_DIR%\MrJadeAI.lnk'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%~dp0start-hidden.vbs\"'; $s.WorkingDirectory = '%~dp0'; $s.Save()"

echo [3/3] Creating Desktop Shortcut for Admin Portal...
set "DESKTOP_DIR=%USERPROFILE%\Desktop"
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%DESKTOP_DIR%\Mr Jade Admin.url'); $s.TargetPath = 'http://localhost:3000/admin'; $s.Save()"

echo Starting Mr. Jade AI Server in background...
wscript.exe "%~dp0start-hidden.vbs"

echo.
echo ============================================
echo   Installation Complete!
echo   Website Chat : http://localhost:3000/
echo   Admin Portal : http://localhost:3000/admin
echo   Auto-Start   : Enabled on Windows Startup
echo ============================================
pause
