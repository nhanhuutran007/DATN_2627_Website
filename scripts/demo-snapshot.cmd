@echo off
rem Baseline data for the live demo (slide 29) on the local Docker stack.
rem   scripts\demo-snapshot.cmd nap    back to the baseline, dates moved to today, demo steps recreated and checked
rem   scripts\demo-snapshot.cmd luu    save the current database and uploads as the new baseline
rem Started by double-click it runs "nap" and asks before replacing anything.
setlocal
chcp 65001 >nul
set "ACTION=%*"
if not defined ACTION set "ACTION=nap"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0demo-snapshot.ps1" %ACTION%
set "CODE=%ERRORLEVEL%"
echo %CMDCMDLINE% | "%SystemRoot%\System32\find.exe" /i "%~nx0" >nul && pause
exit /b %CODE%
