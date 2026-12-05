# Hace que El Gallo POS arranque solo al prender la PC: crea un acceso
# directo en la carpeta "Inicio" de Windows del usuario actual, que abre
# "Iniciar El Gallo POS.bat" (npm install si hace falta + el servidor)
# en una ventana minimizada. No hace falta ser administrador.
#
# Solo texto sin acentos en los mensajes: PowerShell 5 lee este archivo
# con la codificacion vieja de Windows y los acentos saldrian rotos.

$carpetaScript = Split-Path -Parent $MyInvocation.MyCommand.Path
$raiz = Split-Path -Parent $carpetaScript
$iniciar = Join-Path $carpetaScript "Iniciar El Gallo POS.bat"
$icono = Join-Path $raiz "windows-cliente\ElGalloPOS.ico"

if (-not (Test-Path (Join-Path $raiz "src\server.js")) -or -not (Test-Path $iniciar)) {
    Write-Host "Este instalador tiene que estar en la carpeta windows-servidor, adentro de la carpeta del sistema."
    pause
    exit 1
}

# Lo bajado de internet (el ZIP de GitHub) viene "marcado" y Windows lo
# puede frenar con un cartel de seguridad: se desmarca.
Get-ChildItem -Path $carpetaScript -File | Unblock-File -ErrorAction SilentlyContinue

$inicio = [Environment]::GetFolderPath("Startup")
$rutaAcceso = Join-Path $inicio "El Gallo POS (servidor).lnk"

$WshShell = New-Object -ComObject WScript.Shell
$acceso = $WshShell.CreateShortcut($rutaAcceso)
# Se abre a traves de cmd.exe y no el .bat directo: asi Windows no muestra
# el cartel de "archivo descargado de internet" despues de cada
# actualizacion con un ZIP nuevo (que trae el .bat marcado otra vez).
$acceso.TargetPath = $env:ComSpec
$acceso.Arguments = "/c `"`"$iniciar`"`""
$acceso.WorkingDirectory = $raiz
$acceso.WindowStyle = 7
if (Test-Path $icono) { $acceso.IconLocation = $icono }
$acceso.Description = "Arranca el servidor de El Gallo POS"
$acceso.Save()

Write-Host ""
Write-Host "Listo. El Gallo POS va a arrancar solo cada vez que se prenda la PC"
Write-Host "(cuando se entra a Windows con el usuario $env:USERNAME)."
Write-Host ""
Write-Host "Ahora mismo tambien se arranca: queda minimizado en la barra de tareas,"
Write-Host "una ventana negra 'El Gallo POS - servidor (NO CERRAR)'."
Write-Host "Si la cerras, se apaga el sistema."
Write-Host ""
Write-Host "Importante: deja la carpeta del sistema siempre en el mismo lugar:"
Write-Host "  $raiz"
Write-Host ""
Start-Process -FilePath $rutaAcceso
pause
