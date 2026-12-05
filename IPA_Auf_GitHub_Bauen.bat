@echo off
setlocal
set "PATH=C:\Program Files\GitHub CLI;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"
cd /d "%~dp0"
echo ======================================================
echo   UNIT-88 / GymCoach - SideStore .ipa Build auf GitHub
echo ======================================================
echo.

where gh >nul 2>nul
if errorlevel 1 (
  echo [Fehler] GitHub CLI ^(gh^) nicht gefunden.
  pause
  exit /b 1
)

gh auth status >nul 2>nul
if errorlevel 1 (
  echo Einmaliger GitHub-Login im Browser wird gestartet...
  echo Bitte den 8-stelligen Code im Browser bestaetigen!
  echo.
  gh auth login --web -h github.com -p https
  if errorlevel 1 (
    echo [Fehler] GitHub-Login abgebrochen.
    pause
    exit /b 1
  )
)

git remote get-url origin >nul 2>nul
if errorlevel 1 (
  echo Erstelle GitHub-Repository "gym-fuel-coach" und lade Code hoch...
  gh repo create gym-fuel-coach --public --source=. --remote=origin --push
) else (
  echo Lade aktuelle Aenderungen auf GitHub hoch...
  git add -A
  git commit -m "Update UNIT-88" >nul 2>nul
  git push -u origin main
)

echo.
echo ======================================================
echo   FERTIG! Der kostenlose GitHub-Mac baut jetzt in ca.
echo   3-5 Minuten deine fertige GymCoach.ipa fuer SideStore.
echo   Ich oeffne jetzt die GitHub Actions Seite im Browser...
echo ======================================================
gh browse --actions
pause
