@echo off
title Build Cashflow-FX.apk
cd /d "%~dp0"
echo [1/3] Syncing standalone HTML to Android and iOS...
node build_standalone.js
if errorlevel 1 goto :err

for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do set "JAVA_HOME=%%D"
set "ANDROID_HOME=C:\Android\Sdk"
set "PATH=%JAVA_HOME%\bin;C:\Android\gradle-8.7\bin;%PATH%"

echo [2/3] Compiling Android APK...
cd /d "%~dp0android-apk"
call gradle assembleDebug --quiet
if errorlevel 1 goto :err

echo [3/3] Copying Cashflow-FX.apk...
copy /Y "%~dp0android-apk\app\build\outputs\apk\debug\app-debug.apk" "%~dp0Cashflow-FX.apk" >nul
echo.
echo SUCCESS! APK ready at: %~dp0Cashflow-FX.apk
pause
exit /b 0

:err
echo.
echo BUILD FAILED. Check Java JDK 17 / Android SDK paths.
pause
exit /b 1
