@echo off
rem Share the built app (dist\) through a Cloudflare quick tunnel: a public https://....trycloudflare.com link,
rem no account needed. The link changes every time this is started, and stops when you close this window.
rem
rem   share-link.bat          serve the current build (builds first if there is none)
rem   share-link.bat build    rebuild first, then serve
rem
rem Needs cloudflared: winget install --id Cloudflare.cloudflared
setlocal
cd /d "%~dp0"
if "%PORT%"=="" set PORT=4195

if /i "%~1"=="build" (
  echo Building...
  call npm run build || goto :fail
)
if not exist dist\index.html (
  echo No build yet: building...
  call npm run build || goto :fail
)

rem cloudflared: on PATH, or where its installer puts it
set "CF=cloudflared"
where cloudflared >nul 2>nul || set "CF=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not "%CF%"=="cloudflared" if not exist "%CF%" set "CF=%ProgramFiles%\cloudflared\cloudflared.exe"
if not "%CF%"=="cloudflared" if not exist "%CF%" (
  echo cloudflared not found. Install it with:  winget install --id Cloudflare.cloudflared
  goto :fail
)

rem the build, served on this machine in a window of its own (close it to stop serving)
start "Milano build on port %PORT%" cmd /k npx vite preview --host 127.0.0.1 --port %PORT% --strictPort
echo Waiting for the local server...
timeout /t 6 /nobreak >nul

echo.
echo Starting the tunnel. Your public link is the https://....trycloudflare.com address printed below.
echo Close this window (or press Ctrl+C) to take the link down.
echo.
"%CF%" tunnel --no-autoupdate --url http://127.0.0.1:%PORT%
goto :eof

:fail
echo.
echo Could not start the share link.
pause
exit /b 1
