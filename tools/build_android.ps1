# 안드로이드 앱(APK) 다시 만들기 — 노트북에서:  powershell -ExecutionPolicy Bypass -File tools\build_android.ps1
# 안드로이드 빌드 도구는 한글 경로를 못 다뤄서 영문 폴더(C:\tn-build)로 복사해 만든 뒤, 바탕화면에 '희희락락.apk'로 놓는다.
# 필요: JDK 21(C:\Program Files\Microsoft\jdk-21*), Android SDK(C:\Android\Sdk), Gradle 캐시(C:\gradle)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$jdk = (Get-ChildItem "C:\Program Files\Microsoft" -Directory -Filter "jdk-21*" | Select-Object -First 1).FullName
$env:JAVA_HOME = $jdk; $env:ANDROID_HOME = "C:\Android\Sdk"; $env:GRADLE_USER_HOME = "C:\gradle"

Push-Location (Join-Path $root "app")
npx cap sync android | Out-Host
Pop-Location

robocopy (Join-Path $root "app") "C:\tn-build\app" /MIR /XD build .gradle /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Content -Path C:\tn-build\app\android\local.properties -Value "sdk.dir=C\:\\Android\\Sdk" -Encoding ascii
[Environment]::CurrentDirectory = "C:\tn-build\app\android"; Set-Location C:\tn-build\app\android
& .\gradlew.bat assembleDebug --no-daemon -q
$apk = "C:\tn-build\app\android\app\build\outputs\apk\debug\app-debug.apk"
Copy-Item $apk (Join-Path ([Environment]::GetFolderPath("Desktop")) "희희락락.apk") -Force
Write-Host "완료: 바탕화면\희희락락.apk"
