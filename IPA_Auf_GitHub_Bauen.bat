@echo off
setlocal
cd /d "%~dp0"
echo ======================================================
echo   GymCoach - Automatischer SideStore .ipa Build
echo ======================================================
echo.

where gh >nul 2>nul
if errorlevel 1 (
  echo [Fehler] GitHub CLI ^(gh^) nicht gefunden. Bitte kurz Terminal neu starten.
  pause
  exit /b 1
)

gh auth status >nul 2>nul
if errorlevel 1 (
  echo Einmaliger GitHub-Login im Browser wird gestartet...
  gh auth login --web -h github.com -p https
)

git remote get-url origin >nul 2>nul
if errorlevel 1 (
  echo Erstelle GitHub-Repository "gym-fuel-coach" und lade Code hoch...
  gh repo create gym-fuel-coach --public --source=. --remote=origin --push
) else (
  echo Lade aktuelle Aenderungen auf GitHub hoch...
  git add -A
  git commit -m "Update GymCoach" >nul 2>nul
  git push -u origin main
)

echo.
echo Fertig! Der kostenlose GitHub-Mac baut jetzt in ca. 3-5 Min. deine GymCoach.ipa.
echo Ich oeffne direkt die GitHub Actions Seite im Browser...
gh browse --actions
pause
