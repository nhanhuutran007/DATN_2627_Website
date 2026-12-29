@echo off
rem Prepares the live demo (slide 29): recreates the demo data in the running Docker stack and checks every step.
rem   scripts\demo-data.cmd                recreate the data, then wait until both alerts are detected
rem   scripts\demo-data.cmd --kiem-tra     only check, write nothing
rem   scripts\demo-data.cmd --xoa          delete the demo data
rem Environment: COMPOSE_PROJECT (crowdfunding-platform).
setlocal
chcp 65001 >nul
if not defined COMPOSE_PROJECT set "COMPOSE_PROJECT=crowdfunding-platform"
set "BACKEND=%COMPOSE_PROJECT%-backend-1"

docker exec %BACKEND% true >nul 2>&1
if errorlevel 1 (
  echo The backend container %BACKEND% is not running. Start Docker and the project first. 1>&2
  set "CODE=1"
  goto :end
)

rem Use the scripts of this checkout, even when the image was built earlier.
docker cp "%~dp0..\backend\scripts\." %BACKEND%:/app/scripts >nul 2>&1
docker exec %BACKEND% node_modules/.bin/ts-node scripts/seed-demo.ts %*
set "CODE=%ERRORLEVEL%"

:end
rem Keep the window open when started by double-click.
echo %CMDCMDLINE% | "%SystemRoot%\System32\find.exe" /i "%~nx0" >nul && pause
exit /b %CODE%
