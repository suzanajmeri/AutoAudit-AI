@echo off
title AutoAudit AP Enterprise Desk
echo ===================================================
echo Starting AutoAudit AP Enterprise Engine
echo ===================================================

:: Start Backend API
start "AutoAudit Backend API" cmd /k "call .\venv\Scripts\activate.bat && uvicorn app.main:app --host 127.0.0.1 --port 8000"

:: Start Frontend Production Preview
start "AutoAudit Frontend Console" cmd /k "cd frontend && npm run preview -- --host 127.0.0.1 --port 4173"

echo.
echo Services active!
echo Frontend Console: http://localhost:4173/
echo Backend Swagger API: http://localhost:8000/docs
echo ===================================================
pause