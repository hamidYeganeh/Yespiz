param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$keys = Join-Path $env:USERPROFILE 'AppData\Local\Yespiz\YesRide'
$key = Join-Path $keys 'yesride-release.p12'
$tools = Join-Path $env:USERPROFILE 'AppData\Local\Android\Sdk\build-tools\36.0.0'
$src = Join-Path $PSScriptRoot '..\android\app\build\outputs'
$null = New-Item -ItemType Directory -Path $OutputDirectory -Force
$apk = Join-Path $OutputDirectory 'YesRide-1.2.0-rc.apk'
$aab = Join-Path $OutputDirectory 'YesRide-1.2.0-rc.aab'
$secure = ConvertTo-SecureString (Get-Content -LiteralPath (Join-Path $keys 'release.dpapi') -Raw).Trim()
try {
    $env:YR_STOREPASS = [System.Net.NetworkCredential]::new('', $secure).Password
    & "$tools\apksigner.bat" sign --ks $key --ks-key-alias yesride --ks-pass env:YR_STOREPASS --key-pass env:YR_STOREPASS --out $apk "$src\apk\release\app-release-unsigned.apk"
    if ($LASTEXITCODE) {throw 'APK signing failed'}
    & jarsigner -keystore $key -storepass:env YR_STOREPASS -signedjar $aab "$src\bundle\release\app-release.aab" yesride
    if ($LASTEXITCODE) {throw 'App bundle signing failed'}
} finally {
    Remove-Item -LiteralPath Env:YR_STOREPASS -ErrorAction SilentlyContinue
    $secure.Dispose()
}
& "$tools\apksigner.bat" verify --verbose --print-certs $apk
if ($LASTEXITCODE) {throw 'APK signature invalid'}
& jarsigner -verify $aab
if ($LASTEXITCODE) {throw 'App bundle signature invalid'}
& "$tools\aapt.exe" dump badging $apk | Select-String '^package:|^sdkVersion:|^targetSdkVersion:'
Get-FileHash -Algorithm SHA256 -LiteralPath $apk,$aab | ForEach-Object {$_.Hash+'  '+[System.IO.Path]::GetFileName($_.Path)} | Set-Content -Path (Join-Path $OutputDirectory 'SHA256SUMS.txt') -Encoding ascii
