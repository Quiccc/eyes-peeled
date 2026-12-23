# Deploy a commit of this repo to the VPS: upload the files, rebuild, restart the api, check it answers.
#   .\deploy\deploy.ps1 -Server root@your.vps            deploys HEAD (must be committed)
#   .\deploy\deploy.ps1 -Backup                          backs up first; needed when there are new migrations
# Set EYESPEELED_VPS (e.g. root@1.2.3.4) once to leave out -Server; the address stays out of this public repo.
param(
    [string]$Server = $env:EYESPEELED_VPS,
    [string]$Commit = 'HEAD',
    [string]$ApiUrl = 'https://api.eyespeeled.app',
    [switch]$Backup
)

$ErrorActionPreference = 'Stop'
if (-not $Server) { throw 'Say where to deploy: -Server root@host, or set EYESPEELED_VPS.' }
$root = Split-Path $PSScriptRoot -Parent

# Windows' own ssh: it can use the key in the Windows ssh-agent (Git Bash's can't).
$sshDir = Join-Path $env:SystemRoot 'System32\OpenSSH'
$sshOptions = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15')

function Assert-Ok([string]$what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }

$sha = git -C $root rev-parse --short $Commit
Assert-Ok 'git rev-parse'
if ($Commit -eq 'HEAD' -and (git -C $root status --porcelain)) { throw 'There are uncommitted changes, and they would not be deployed. Commit them first.' }

$name = "ep-$sha-$([DateTime]::UtcNow.ToString('yyyyMMddHHmmss'))"
$archive = Join-Path $env:TEMP "$name.tar.gz"
$script = Join-Path $env:TEMP "$name.sh"
try {
    # autocrlf off: otherwise every file gets Windows line endings and the shell scripts break.
    git -C $root -c core.autocrlf=false archive --format=tar.gz -o $archive $Commit
    Assert-Ok 'git archive'

    $runBackup = if ($Backup) { 'bash deploy/backup.sh' } else { 'echo "No backup asked for."' }
    # caddy restarts too: its mounted config file is replaced by the upload, which a reload doesn't notice.
    $remote = @"
set -euo pipefail
trap 'rm -f /tmp/$name.tar.gz /tmp/$name.sh' EXIT
cd /opt/eyespeeled
$runBackup
tar -xzf /tmp/$name.tar.gz -C /opt/eyespeeled
cd deploy
docker compose build api
docker compose up -d
docker compose up -d --force-recreate --no-deps api
docker compose restart caddy
"@
    [IO.File]::WriteAllText($script, $remote.Replace("`r`n", "`n"))

    Write-Host "Deploying $sha..."
    & "$sshDir\scp.exe" @sshOptions $archive $script "${Server}:/tmp/"
    Assert-Ok 'Upload'
    & "$sshDir\ssh.exe" @sshOptions $Server "bash /tmp/$name.sh"
    Assert-Ok 'Deploy'
}
finally {
    Remove-Item $archive, $script -ErrorAction SilentlyContinue
}

for ($i = 0; $i -lt 30; $i++) {
    try {
        if ((Invoke-RestMethod "$ApiUrl/health" -TimeoutSec 5).ok) { Write-Host "Deployed $sha. $ApiUrl/health is OK."; exit 0 }
    } catch { Start-Sleep -Seconds 2 }
}
throw "$ApiUrl/health does not answer. Look at: docker compose logs --tail 100 api"
