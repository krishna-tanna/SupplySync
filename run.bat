@echo off
setlocal
title SupplySync AI
cd /d "%~dp0"

echo ========================================================
echo            Starting SupplySync AI...
echo ========================================================

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] Installing npm dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

REM Auto-start Python FastAPI AI backend in a separate window if venv is ready
if exist "ai_backend\.venv\Scripts\python.exe" (
    echo [INFO] Launching Python AI Backend on port 8000...
    start "SupplySync AI Backend (Port 8000)" cmd /k "cd /d "%~dp0ai_backend" && .venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000"
)

REM Check Expo CLI login (krishnat27)
echo [INFO] Checking Expo CLI account...
call npx expo whoami krishnat27
if errorlevel 1 (
    echo [INFO] Not logged in to Expo CLI. Logging in as krishnat27...
    call npx expo login -u krishnat27
)

REM Enable direct auto-login on launch
set "EXPO_PUBLIC_AUTO_LOGIN=true"

echo [INFO] Launching Expo Dev Server (fresh cache)...
call npx expo start -c
pause
exit /b %ERRORLEVEL%
