@echo off
setlocal EnableExtensions
chcp 65001 >nul
title DeezerPulse — Установщик

set "REPO_URL=https://github.com/Morkimn/DeezerPulse.git"
set "DEFAULT_DIR=%LOCALAPPDATA%\DeezerPulse"

echo ====================================================
echo   DeezerPulse — Установщик мода для Deezer Desktop
echo ====================================================
echo.
echo Папка установки по умолчанию:
echo   %DEFAULT_DIR%
echo.
set "INSTALL_DIR="
set /p "INSTALL_DIR=Укажите папку установки (Enter = по умолчанию): "
if not defined INSTALL_DIR set "INSTALL_DIR=%DEFAULT_DIR%"
set "INSTALL_DIR=%INSTALL_DIR:"=%"
if not defined INSTALL_DIR set "INSTALL_DIR=%DEFAULT_DIR%"
if "%INSTALL_DIR:~-1%"=="\" set "INSTALL_DIR=%INSTALL_DIR:~0,-1%"

set "ACTION=install"
if not exist "%INSTALL_DIR%\.git" goto :check_deps

echo.
echo Обнаружена установленная копия в "%INSTALL_DIR%".
echo   [1] Обновить с GitHub и переустановить патч (по умолчанию)
echo   [2] Починить патч после обновления Deezer (без Git / офлайн)
echo   [3] Удалить мод из Deezer
echo.
set "CHOICE="
set /p "CHOICE=Выберите действие (1/2/3, Enter = 1): "
if defined CHOICE set "CHOICE=%CHOICE:"=%"
if defined CHOICE set "CHOICE=%CHOICE: =%"
if "%CHOICE%"=="2" set "ACTION=repair"
if "%CHOICE%"=="3" set "ACTION=uninstall"

:check_deps
echo.
if /i not "%ACTION%"=="install" goto :check_node

echo [1/3] Проверка зависимостей (Git и Node.js 22+)...

call :find_git
if not defined GIT_EXE (
  echo Git не найден. Попытка установить через winget...
  where winget >nul 2>&1
  if errorlevel 1 (
    echo [Ошибка] Git не найден и winget недоступен.
    echo Установите Git вручную: https://git-scm.com/download/win
    goto :fail
  )
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
  call :find_git
)
if not defined GIT_EXE (
  echo [Ошибка] Не удалось найти Git после установки. Перезапустите батник.
  goto :fail
)
goto :check_node_run

:check_node
echo [1/2] Проверка Node.js 22+...

:check_node_run
call :find_node
if not defined NODE_EXE (
  echo Node.js 22+ не найден. Попытка установить через winget...
  where winget >nul 2>&1
  if errorlevel 1 (
    echo [Ошибка] Node.js 22+ не найден и winget недоступен.
    echo Установите Node.js LTS вручную: https://nodejs.org/
    goto :fail
  )
  winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
  call :find_node
)
if not defined NODE_EXE (
  echo [Ошибка] Требуется Node.js 22+. Перезапустите батник после установки Node.js.
  goto :fail
)

if defined GIT_EXE for %%G in ("%GIT_EXE%") do set "PATH=%%~dpG;%PATH%"
for %%N in ("%NODE_EXE%") do set "PATH=%%~dpN;%PATH%"

if /i "%ACTION%"=="uninstall" goto :do_uninstall
if /i "%ACTION%"=="repair" goto :do_repair

echo.
if exist "%INSTALL_DIR%\.git" (
  echo [2/3] Обновление существующей установки в "%INSTALL_DIR%"...
  "%GIT_EXE%" -C "%INSTALL_DIR%" fetch --quiet origin main
  if errorlevel 1 goto :git_fail
  "%GIT_EXE%" -C "%INSTALL_DIR%" checkout -q main
  if errorlevel 1 goto :git_fail
  "%GIT_EXE%" -C "%INSTALL_DIR%" pull --ff-only origin main
  if errorlevel 1 goto :git_fail
) else (
  echo [2/3] Скачивание DeezerPulse с GitHub в "%INSTALL_DIR%"...
  "%GIT_EXE%" clone --branch main "%REPO_URL%" "%INSTALL_DIR%"
  if errorlevel 1 goto :git_fail
)

echo.
echo [3/3] Установка мода в Deezer Desktop...
"%NODE_EXE%" "%INSTALL_DIR%\mod\patcher.mjs" install --relaunch
if errorlevel 1 goto :ask_deezer
goto :done

:do_repair
echo.
echo [2/2] Восстановление патча в Deezer Desktop...
"%NODE_EXE%" "%INSTALL_DIR%\mod\patcher.mjs" install --relaunch
if errorlevel 1 goto :ask_deezer
goto :done

:do_uninstall
echo.
echo [2/2] Удаление мода из Deezer Desktop...
"%NODE_EXE%" "%INSTALL_DIR%\mod\patcher.mjs" uninstall --relaunch
if errorlevel 1 goto :ask_deezer
goto :done_uninstall

:ask_deezer
echo.
set "DEEZER_PATH="
set /p "DEEZER_PATH=Если Deezer.exe не найден, укажите полный путь к нему (Enter = отмена): "
if not defined DEEZER_PATH goto :fail
set "DEEZER_PATH=%DEEZER_PATH:"=%"
if not defined DEEZER_PATH goto :fail
if /i "%ACTION%"=="uninstall" (
  "%NODE_EXE%" "%INSTALL_DIR%\mod\patcher.mjs" uninstall --deezer "%DEEZER_PATH%" --relaunch
  if errorlevel 1 goto :fail
  goto :done_uninstall
)
"%NODE_EXE%" "%INSTALL_DIR%\mod\patcher.mjs" install --deezer "%DEEZER_PATH%" --relaunch
if errorlevel 1 goto :fail
goto :done

:done_uninstall
echo.
echo ====================================================
echo   Готово! Мод DeezerPulse удалён из Deezer.
echo ====================================================
echo.
pause
exit /b 0

:done

echo.
echo ====================================================
echo   Готово! DeezerPulse установлен!
echo ====================================================
echo Папка мода: %INSTALL_DIR%
echo Настройки:  клик по аватару -^> Настройки мода (или Alt+M)
echo Обновления: мод будет сам обновляться с GitHub и перезапускаться.
echo.
pause
exit /b 0

:git_fail
echo.
echo [Ошибка] Не удалось скачать или обновить репозиторий с GitHub.
echo Проверьте подключение к интернету и права на папку "%INSTALL_DIR%".
goto :fail

:fail
echo.
echo Установка не завершена.
pause
exit /b 1

:find_git
set "GIT_EXE="
for /f "delims=" %%I in ('where git 2^>nul') do if not defined GIT_EXE set "GIT_EXE=%%I"
if not defined GIT_EXE if exist "%ProgramFiles%\Git\cmd\git.exe" set "GIT_EXE=%ProgramFiles%\Git\cmd\git.exe"
if not defined GIT_EXE if exist "%ProgramFiles(x86)%\Git\cmd\git.exe" set "GIT_EXE=%ProgramFiles(x86)%\Git\cmd\git.exe"
if not defined GIT_EXE if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" set "GIT_EXE=%LOCALAPPDATA%\Programs\Git\cmd\git.exe"
exit /b 0

:find_node
set "NODE_EXE="
set "NODE_CANDIDATE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_CANDIDATE set "NODE_CANDIDATE=%%I"
if not defined NODE_CANDIDATE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_CANDIDATE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_CANDIDATE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_CANDIDATE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_CANDIDATE exit /b 0
set "NODE_MAJOR=0"
for /f "tokens=1 delims=." %%V in ('call "%NODE_CANDIDATE%" -p "process.versions.node" 2^>nul') do set "NODE_MAJOR=%%V"
if %NODE_MAJOR% GEQ 22 set "NODE_EXE=%NODE_CANDIDATE%"
exit /b 0
