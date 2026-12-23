# Build the signed Android release (AAB for Play, APK for installing over USB).
#   .\mobile\scripts\build-android.ps1            output: ~/eyes-peeled-builds/versionCode-N/
#
# The settings come from mobile/.env.release (copy .env.release.example), never from .env.local, which is set
# up for local development with the mock API. Signing uses EYESPEELED_UPLOAD_* in ~/.gradle/gradle.properties.
# Raise android.versionCode in app.json first: Play refuses a number it has seen.
param([switch]$Force)

$ErrorActionPreference = 'Stop'
$mobile = Split-Path $PSScriptRoot -Parent
function Assert-Ok([string]$what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }

$envFile = Join-Path $mobile '.env.release'
if (-not (Test-Path -LiteralPath $envFile)) { throw 'mobile/.env.release is missing. Copy .env.release.example and fill it in.' }
$settings = @{}
foreach ($line in Get-Content -LiteralPath $envFile -Encoding UTF8) {
    if ($line -match '^\s*([A-Z][A-Z0-9_]*)=(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim() }
}
$required = 'EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY', 'EXPO_PUBLIC_GCP_PROJECT_NUMBER', 'GOOGLE_SERVICES_JSON'
$missing = $required | Where-Object { -not $settings[$_] }
if ($missing) { throw "Not set in .env.release: $($missing -join ', ')" }
if ($settings['EXPO_PUBLIC_API_URL'] -notlike 'https://*') { throw 'EXPO_PUBLIC_API_URL must be https.' }
if ($settings['EXPO_PUBLIC_REVENUECAT_ANDROID_KEY'] -notlike 'goog_*') { throw 'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY must be the Play key (goog_...), not the Test Store key.' }

$app = (Get-Content -LiteralPath (Join-Path $mobile 'app.json') -Raw -Encoding UTF8 | ConvertFrom-Json).expo
$out = Join-Path $HOME "eyes-peeled-builds\versionCode-$($app.android.versionCode)"
if ((Test-Path -LiteralPath $out) -and -not $Force) { throw "$out exists. Raise android.versionCode in app.json, or use -Force to replace that build." }

$settings['NODE_ENV'] = 'production'
$settings['EXPO_PUBLIC_USE_MOCK_API'] = 'false'
# Expo doesn't read any .env file, so nothing from .env.local can end up in the build.
$settings['EXPO_NO_DOTENV'] = '1'
if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\jlink.exe")) { $settings['JAVA_HOME'] = 'C:\Program Files\Android\Android Studio\jbr' }

$before = @{}
# Development settings left in this window must not leak in either.
Get-ChildItem env: | Where-Object { $_.Name -like 'EXPO_PUBLIC_*' } | ForEach-Object { $before[$_.Name] = $_.Value; Remove-Item "env:$($_.Name)" }
foreach ($key in $settings.Keys) {
    if (-not $before.ContainsKey($key)) { $before[$key] = [Environment]::GetEnvironmentVariable($key) }
    Set-Item "env:$key" $settings[$key]
}
Push-Location $mobile
try {
    Write-Host "Building Eyes Peeled $($app.version) (versionCode $($app.android.versionCode)) for $($settings['EXPO_PUBLIC_API_URL'])"
    npx expo prebuild --platform android --clean
    Assert-Ok 'expo prebuild'
    Push-Location android
    try {
        .\gradlew.bat bundleRelease assembleRelease
        Assert-Ok 'gradlew'
    } finally { Pop-Location }

    $build = Join-Path $mobile 'android\app\build\outputs'
    # Without this rule R8 drops WorkManager's database constructor and the app crashes on launch.
    if (-not (Select-String -LiteralPath "$build\mapping\release\seeds.txt" -SimpleMatch 'androidx.work.impl.WorkDatabase_Impl: WorkDatabase_Impl()' -Quiet)) {
        throw 'The Room keep rule is not in the build (see extraProguardRules in app.json). Do not ship it.'
    }
    New-Item -ItemType Directory -Force $out | Out-Null
    Copy-Item "$build\bundle\release\app-release.aab", "$build\apk\release\app-release.apk", "$build\mapping\release\mapping.txt" $out
    Write-Host "Done: $out"
} finally {
    Pop-Location
    foreach ($key in $before.Keys) { if ($null -eq $before[$key]) { Remove-Item "env:$key" -ErrorAction SilentlyContinue } else { Set-Item "env:$key" $before[$key] } }
}
