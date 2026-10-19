# =============================================================================
# new-verified-backup.ps1
# Creates a verified pg_dump (-Fc) backup with a machine-readable README:
# SHA-256, size, tool version, and pg_restore TOC sanity check.
#
# STATUS: PREPARED - NOT YET EXECUTED ANYWHERE (this workstation has no
# pg_dump/pg_restore on PATH). Written for the operator who holds credentials.
# Never writes the password to disk; prompts as a SecureString and clears it.
#
# Usage:
#   powershell -File scripts/backup/new-verified-backup.ps1 -PoolerHost <host>
#   automation: set PGPASSWORD in the session and add -UseEnvironmentPassword
#   to skip the interactive prompt (the value is never written to disk).
# =============================================================================
param(
    [Parameter(Mandatory = $true)][string]$PoolerHost,
    [string]$Database = "postgres",
    [string]$DbUser = "postgres",
    [int]$Port = 5432,
    [string]$OutRoot = "C:\Users\mazen\AppData\Local\WhiteTemplate-Backups",
    [switch]$UseEnvironmentPassword
)

$ErrorActionPreference = "Stop"

$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
if (-not $pgDump) {
    Write-Host "FAIL: pg_dump NOT FOUND on PATH. Install PostgreSQL client tools (major version >= server) first." -ForegroundColor Red
    exit 1
}
$pgRestore = Get-Command pg_restore -ErrorAction SilentlyContinue
if (-not $pgRestore) {
    Write-Host "FAIL: pg_restore NOT FOUND on PATH." -ForegroundColor Red
    exit 1
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outDir = Join-Path $OutRoot "$stamp-live"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$dumpPath = Join-Path $outDir "gntpxffonjvnvadjclpl.dump"

if ($UseEnvironmentPassword) {
    if (-not $env:PGPASSWORD) {
        Write-Host "FAIL: -UseEnvironmentPassword was set but PGPASSWORD is empty in this session." -ForegroundColor Red
        exit 2
    }
    Write-Host "Using PGPASSWORD from the current session (no prompt)."
} else {
    $secure = Read-Host -AsSecureString "Enter DB password for '$DbUser' (never written to disk)"
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    $env:PGPASSWORD = $plain
    $plain = $null
}

try {
    Write-Host "Running pg_dump -> $dumpPath"
    & pg_dump -Fc --no-owner --no-privileges -h $PoolerHost -p $Port -U $DbUser -d $Database -f $dumpPath
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
} finally {
    if (-not $UseEnvironmentPassword) {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
}

$hash = (Get-FileHash $dumpPath -Algorithm SHA256).Hash.ToLower()
$size = (Get-Item $dumpPath).Length
if ($size -le 0) { throw "Dump file is empty: $dumpPath" }

$tocLines = (& pg_restore -l $dumpPath | Measure-Object -Line).Lines
if ($tocLines -lt 100) { throw "pg_restore -l returned only $tocLines entries - dump looks wrong." }
$toolVersion = (& pg_dump --version)

$readme = @"
Backup dump : $dumpPath
Created UTC : $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))
SHA-256     : $hash
Bytes       : $size
Tool        : $toolVersion
pg_restore TOC entries: $tocLines

NEXT STEPS (per docs/SAFE_BACKUP_AND_RESTORE_RUNBOOK.md):
1. pg_restore this dump into an isolated scratch instance (restore rehearsal).
2. Verify row counts + policies + functions parity (?4.3).
3. Only after that: record this SHA-256 in wt.confirm_recovery_sha256 when
   executing the gated reset script.
"@
Set-Content -Path (Join-Path $outDir "README.md") -Value $readme

Write-Host "PASS: dump written and hashed." -ForegroundColor Green
Write-Host "  Dump   : $dumpPath"
Write-Host "  SHA-256: $hash"
Write-Host "  README : $(Join-Path $outDir 'README.md')"
exit 0
