@echo off
REM =============================================================================
REM Backup database PostgreSQL KSP Syariah (Windows) -> backups\
REM   ksp_YYYYMMDD_HHMMSS.sql   (plain SQL)   -> restore: psql URL < file.sql
REM   ksp_YYYYMMDD_HHMMSS.dump  (format custom) -> restore: pg_restore --clean --if-exists --no-owner -d URL file.dump
REM
REM Pemakaian      : scripts\backup-db.bat
REM Opsi (env)     : set BACKUP_DIR=E:\Backup\KSP   set RETENTION_DAYS=60
REM                  set PG_BIN=C:\Program Files\PostgreSQL\17\bin   (jika pg_dump tidak di PATH)
REM Jadwal harian  : schtasks /Create /SC DAILY /ST 23:30 /TN "KSP Backup DB" ^
REM                  /TR "\"C:\KSP\app\scripts\backup-db.bat\""
REM =============================================================================
setlocal EnableExtensions EnableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
pushd "%SCRIPT_DIR%.." >nul
set "PROJECT_DIR=%CD%"
popd >nul

if not defined BACKUP_DIR set "BACKUP_DIR=%PROJECT_DIR%\backups"
if not defined RETENTION_DAYS set "RETENTION_DAYS=30"

REM Ambil DATABASE_URL dari .env bila belum ada di environment
if not defined DATABASE_URL (
  if exist "%PROJECT_DIR%\.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("%PROJECT_DIR%\.env") do (
      if /i "%%A"=="DATABASE_URL" set "DATABASE_URL=%%~B"
    )
  )
)
if not defined DATABASE_URL (
  echo ERROR: DATABASE_URL tidak ditemukan di environment maupun .env
  exit /b 1
)

REM Buang query string Prisma (?schema=public) yang tidak dikenali pg_dump
for /f "tokens=1 delims=?" %%U in ("%DATABASE_URL%") do set "PG_URL=%%U"

set "PG_DUMP=pg_dump"
set "PG_RESTORE=pg_restore"
if defined PG_BIN (
  set "PG_DUMP=%PG_BIN%\pg_dump.exe"
  set "PG_RESTORE=%PG_BIN%\pg_restore.exe"
)
"%PG_DUMP%" --version >nul 2>&1
if errorlevel 1 (
  echo ERROR: pg_dump tidak ditemukan. Tambahkan folder bin PostgreSQL ke PATH atau set PG_BIN.
  exit /b 1
)

if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%T"
set "SQL_FILE=%BACKUP_DIR%\ksp_%STAMP%.sql"
set "DUMP_FILE=%BACKUP_DIR%\ksp_%STAMP%.dump"

echo [%DATE% %TIME%] Backup dimulai -^> %BACKUP_DIR%
"%PG_DUMP%" --no-owner --no-privileges --format=plain --file="%SQL_FILE%" "%PG_URL%"
if errorlevel 1 ( echo ERROR: pg_dump .sql gagal & exit /b 1 )
"%PG_DUMP%" --no-owner --no-privileges --format=custom --file="%DUMP_FILE%" "%PG_URL%"
if errorlevel 1 ( echo ERROR: pg_dump .dump gagal & exit /b 1 )

REM Verifikasi file .dump dapat dibaca
"%PG_RESTORE%" --list "%DUMP_FILE%" >nul
if errorlevel 1 ( echo ERROR: file .dump rusak & exit /b 1 )

echo [%DATE% %TIME%] OK: %SQL_FILE%
echo [%DATE% %TIME%] OK: %DUMP_FILE%

REM Retensi: hapus backup lebih tua dari RETENTION_DAYS hari
forfiles /p "%BACKUP_DIR%" /m ksp_*.* /d -%RETENTION_DAYS% /c "cmd /c del @path" >nul 2>&1

echo [%DATE% %TIME%] Selesai (retensi %RETENTION_DAYS% hari).
endlocal
exit /b 0
