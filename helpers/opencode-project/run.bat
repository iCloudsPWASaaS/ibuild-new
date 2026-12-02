@echo off
cd /d "%~dp0"

set PORT=3000
set TYPE_OF_BUILD=
if exist .env (
  for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
    if "%%a"=="PORT" set PORT=%%b
    if "%%a"=="TYPE_OF_BUILD" set TYPE_OF_BUILD=%%b
  )
)

rem Run in this folder, or in app/ when the project lives there.
set APPDIR=%~dp0
if exist "%~dp0app\package.json" set APPDIR=%~dp0app
if exist "%~dp0app\artisan" set APPDIR=%~dp0app
if exist "%~dp0app\index.php" set APPDIR=%~dp0app
if exist "%~dp0app\requirements.txt" set APPDIR=%~dp0app
cd /d "%APPDIR%"

if /I "%TYPE_OF_BUILD%"=="NODE" goto node
if /I "%TYPE_OF_BUILD%"=="PHP" goto php
if /I "%TYPE_OF_BUILD%"=="PYTHON" goto python

rem Fallback: detect from the files.
if exist "package.json" goto node
if exist "artisan" goto php
if exist "index.php" goto php
if exist "requirements.txt" goto python

echo No TYPE_OF_BUILD and no recognised entry point found.
pause
goto :end

:node
echo Starting Node app on port %PORT%...
if not exist node_modules npm install
npm run dev
goto :end

:php
echo Starting PHP app on port %PORT%...
if exist "artisan" (
  php artisan serve --port=%PORT%
) else (
  php -S localhost:%PORT%
)
goto :end

:python
echo Starting Python app on port %PORT%...
if exist requirements.txt pip install -r requirements.txt
if exist main.py (
  python main.py
) else (
  python -m uvicorn main:app --port %PORT% --reload
)
goto :end

:end
