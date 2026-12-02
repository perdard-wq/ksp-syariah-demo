@echo off
REM Memicu pengingat jatuh tempo angsuran (H-3). Jadwalkan harian via Task Scheduler:
REM   schtasks /Create /SC DAILY /ST 07:00 /TN "KSP Pengingat Angsuran" /TR "\"C:\KSP\app\scripts\run-due-reminders.bat\""
REM Membaca CRON_SECRET dan APP_URL (default http://localhost:3000) dari .env
setlocal
set "PROJECT_DIR=%~dp0.."
for /f "usebackq tokens=1,* delims==" %%A in ("%PROJECT_DIR%\.env") do (
  if /i "%%A"=="CRON_SECRET" set "CRON_SECRET=%%~B"
  if /i "%%A"=="APP_URL" set "APP_URL=%%~B"
)
if not defined APP_URL set "APP_URL=http://localhost:3000"
if not defined CRON_SECRET ( echo ERROR: CRON_SECRET belum diisi di .env & exit /b 1 )
curl -s -X POST -H "Authorization: Bearer %CRON_SECRET%" "%APP_URL%/api/cron/due-reminders"
echo.
endlocal
