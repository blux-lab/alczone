@echo off
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 (
 echo Node.js 24 LTS ve npm gerekli. https://nodejs.org/
 pause
 exit /b 1
)
call npm.cmd install --no-audit --no-fund
if errorlevel 1 goto failure
call npm.cmd run build:win
if errorlevel 1 goto failure
explorer.exe "%~dp0dist"
exit /b 0
:failure
echo Kurulum dosyasi olusturulamadi.
pause
exit /b 1
