@echo off
REM Doble clic en este archivo para que El Gallo POS arranque solo cada vez que se prende la PC.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar arranque automatico.ps1"
