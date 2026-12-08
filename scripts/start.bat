@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

echo ==================================================
echo   极简进销存 (Simple Inventory) - Windows 启动脚本
echo ==================================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22 LTS 或更高版本：https://nodejs.org/
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%a in ('node -v') do set NODE_MAJOR=%%a
set NODE_MAJOR=%NODE_MAJOR:v=%
if %NODE_MAJOR% LSS 22 (
  echo [错误] 当前 Node.js 版本过低，本系统使用内置 node:sqlite，需要 Node.js 22.14+。
  node -v
  pause
  exit /b 1
)

cd /d "%~dp0\.."

if not exist "node_modules" (
  echo [1/3] 首次运行，正在安装依赖...
  call npm install
  if %errorlevel% neq 0 (
    echo [错误] 依赖安装失败。
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo [2/3] 正在构建前端与服务端产物...
  call npm run build
  if %errorlevel% neq 0 (
    echo [错误] 项目构建失败。
    pause
    exit /b 1
  )
)

if "%PORT%"=="" set PORT=3000
echo [3/3] 正在启动服务：http://localhost:%PORT%
start "" "http://localhost:%PORT%"
call npm start
pause
