@echo off
title Stop Mr. Jade AI Server
echo Stopping Mr. Jade AI Server...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Mr. Jade AI Server stopped.
pause
