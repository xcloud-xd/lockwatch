@echo off
setlocal
where npm >nul 2>nul
if errorlevel 1 (
  echo lookport install: npm not found. Install Node.js ^(includes npm^) first, then rerun.
  echo Manual install: git clone https://github.com/xcloud-xd/lookport.git ^&^& cd lookport ^&^& npm install -g .
  exit /b 1
)

where git >nul 2>nul
if errorlevel 1 (
  echo lookport install: git not found. Use scripts\install.ps1 or install Git.
  exit /b 1
)

set "TMPDIR=%TEMP%\lookport-install-%RANDOM%%RANDOM%"
mkdir "%TMPDIR%" || exit /b 1
git clone --depth 1 https://github.com/xcloud-xd/lookport.git "%TMPDIR%\lookport"
if errorlevel 1 goto :fail
call npm install -g "%TMPDIR%\lookport"
if errorlevel 1 goto :fail
echo Done. Run: lookport --help
rmdir /s /q "%TMPDIR%" >nul 2>nul
exit /b 0

:fail
rmdir /s /q "%TMPDIR%" >nul 2>nul
exit /b 1