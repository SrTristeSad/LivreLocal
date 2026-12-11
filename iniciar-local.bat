@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Instale o Node.js 22.13 ou superior antes de iniciar.
 pause
 exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
 echo Atualize o Node.js para 22.13 ou superior.
 pause
 exit /b 1
)
if not defined DATABASE_URL (
 echo Defina DATABASE_URL antes de iniciar.
 pause
 exit /b 1
)
if not defined REDIS_URL (
 echo Defina REDIS_URL antes de iniciar.
 pause
 exit /b 1
)
if not exist node_modules\pg\package.json (
 call npm install --omit=dev --no-audit --no-fund
 if errorlevel 1 (
  echo Nao foi possivel instalar as dependencias.
  pause
  exit /b 1
 )
)
echo Abra http://127.0.0.1:3000/install no navegador.
echo Para obter a chave inicial, em outro terminal execute npm run setup:key.
echo Para encerrar, pressione Ctrl+C.
call npm start
pause
