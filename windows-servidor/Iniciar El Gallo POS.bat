@echo off
REM ==========================================================
REM  Arranca el servidor de El Gallo POS: lo mismo que abrir
REM  cmd en la carpeta y hacer "npm install" y "npm start".
REM  Lo abre Windows solo al prender la PC si se instalo el
REM  arranque automatico ("Instalar arranque automatico.bat"),
REM  pero tambien se puede abrir con doble clic.
REM ==========================================================
title El Gallo POS - servidor (NO CERRAR)
cd /d "%~dp0.."

where node >nul 2>&1
if errorlevel 1 (
  echo No se encontro Node.js en esta PC: sin Node el sistema no puede arrancar.
  echo Instalalo desde https://nodejs.org y volve a probar.
  pause
  exit /b 1
)

:chequear
REM Si el sistema ya esta funcionando - por ejemplo, se arranco a mano en
REM otra ventana - no se abre otro: chocarian por el mismo puerto.
node -e "require('net').connect(3000,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1)).setTimeout(3000,()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 (
  echo El Gallo POS ya esta funcionando en esta PC. Esta ventana se cierra sola.
  timeout /t 10 >nul
  exit /b 0
)

REM npm install solo cuando hace falta: la primera vez, o cuando una
REM actualizacion trajo un package-lock.json distinto al ultimo instalado.
if not exist "node_modules\" goto instalar
fc /b "package-lock.json" "node_modules\.gallo-instalado.lock" >nul 2>&1
if errorlevel 1 goto instalar
goto arrancar

:instalar
echo Instalando lo que necesita el sistema - npm install. Puede tardar unos minutos...
call npm install
if errorlevel 1 goto instalar_fallo
copy /y "package-lock.json" "node_modules\.gallo-instalado.lock" >nul
goto arrancar

:instalar_fallo
echo.
echo No se pudo completar npm install. Revisa que haya internet.
echo Se intenta arrancar el sistema igual...
timeout /t 10 >nul

:arrancar
if not exist "data\" mkdir "data"
REM El log se renueva cuando pasa de 5 MB: queda el anterior como respaldo.
if exist "data\servidor.log" for %%A in ("data\servidor.log") do if %%~zA GTR 5000000 move /y "data\servidor.log" "data\servidor-anterior.log" >nul
cls
echo ==========================================================
echo    EL GALLO POS ESTA FUNCIONANDO
echo.
echo    NO CIERRES ESTA VENTANA: si la cerras se apaga el sistema.
echo    La podes minimizar.
echo.
echo    Para entrar desde esta PC: http://localhost:3000
echo    Lo que va informando el sistema se guarda en data\servidor.log
echo ==========================================================
echo.>> "data\servidor.log"
echo [%date% %time%] Arranca El Gallo POS>> "data\servidor.log"
REM Lo que escribe el sistema va al archivo y no a esta ventana a proposito:
REM si alguien hace clic adentro de la ventana, Windows la "congela" para
REM seleccionar texto, y el sistema quedaria trabado hasta apretar una tecla.
node src\server.js >> "data\servidor.log" 2>&1
echo [%date% %time%] El sistema se detuvo>> "data\servidor.log"
echo.
echo El sistema se detuvo. Ultimas lineas de data\servidor.log:
echo ----------------------------------------------------------
powershell -NoProfile -Command "Get-Content -Path 'data\servidor.log' -Tail 15 -Encoding UTF8"
echo ----------------------------------------------------------
echo Se vuelve a arrancar solo en 15 segundos. Para apagarlo, cerra esta ventana.
timeout /t 15 /nobreak >nul
goto chequear
