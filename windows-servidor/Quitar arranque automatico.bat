@echo off
REM Saca el arranque automatico: El Gallo POS deja de abrirse solo al prender la PC.
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\El Gallo POS (servidor).lnk" >nul 2>&1
echo Listo: El Gallo POS ya no arranca solo al prender la PC.
echo Para volver a activarlo: doble clic en "Instalar arranque automatico.bat".
pause
