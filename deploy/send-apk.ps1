param(
    [string]$Apk = '',
    [string]$EnvFile = '',
    [string]$Version = ''
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Apk) {
    $Apk = Join-Path $here '..\android\app\build\outputs\apk\release\app-release.apk'
    if (-not $Version) {
        $Version = '1.0.' + (Select-String -Path (Join-Path $here '..\android\version.properties') -Pattern '^build=(\d+)').Matches.Groups[1].Value
    }
}
if (-not $EnvFile) { $EnvFile = Join-Path $here '..\..\activization_bot\vault\env\motivation-bot-vm.env' }

if (-not (Test-Path -LiteralPath $Apk)) { throw "APK not found: $Apk" }
$size = (Get-Item -LiteralPath $Apk).Length
if ($size -gt 50MB) { throw ("APK is {0:N1} MB, the Bot API takes at most 50 MB" -f ($size / 1MB)) }
if (-not (Test-Path -LiteralPath $EnvFile)) { throw "bot env file not found: $EnvFile" }

$vars = @{}
foreach ($line in Get-Content -LiteralPath $EnvFile) {
    if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') { $vars[$Matches[1]] = $Matches[2].Trim().Trim('"') }
}
$token = $vars['TELEGRAM_BOT_TOKEN']
$chat = $vars['BOT_CHAT_CHAT_ID']
if (-not $token -or -not $chat) { throw "TELEGRAM_BOT_TOKEN or BOT_CHAT_CHAT_ID is missing in $EnvFile" }

if (-not $Version -and ([IO.Path]::GetFileNameWithoutExtension($Apk) -match '(\d+\.\d+\.\d+)')) { $Version = $Matches[1] }
$name = if ($Version) { "phone-focus-$Version.apk" } else { 'phone-focus.apk' }
$caption = if ($Version) { "phone-focus $Version" } else { 'phone-focus' }
$copy = Join-Path ([IO.Path]::GetTempPath()) $name
Copy-Item -LiteralPath $Apk -Destination $copy -Force
try {
    $answer = & curl.exe -s -m 600 --form-string "chat_id=$chat" --form-string "caption=$caption" -F "document=@$copy;type=application/vnd.android.package-archive" "https://api.telegram.org/bot$token/sendDocument"
} finally {
    Remove-Item -LiteralPath $copy -Force -ErrorAction SilentlyContinue
}
if (-not $answer) { throw 'no answer from the Bot API' }
$reply = $answer | ConvertFrom-Json
if (-not $reply.ok) { throw "Telegram refused the file: $($reply.description)" }
Write-Host ("sent {0} ({1:N1} MB) to chat {2}" -f $reply.result.document.file_name, ($size / 1MB), $chat)
