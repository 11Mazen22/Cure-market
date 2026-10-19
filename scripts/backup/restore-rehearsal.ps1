# =============================================================================
# restore-rehearsal.ps1
# B-01 restore rehearsal (operator-run): validates a pg_dump bundle produced by
# new-verified-backup.ps1, restores it into a scratch database, then runs the
# committed parity verification (verify-restore-parity.ps1) against the restore.
#
# STATUS: PREPARED - parse-checked; requires pg_restore/psql + a scratch target
# (neither exists on the audit workstation, so only fail-closed paths are
# testable there).
#
# SAFETY
#   * REFUSES to run against the production project host (hardcoded ref deny).
#   * Never drops anything: if the scratch database already exists it aborts.
#   * Never writes the password to disk; prompts once and reuses it in-process.
#   * Writes a machine-readable rehearsal evidence JSON next to the dump.
#
# PREREQUISITES (checked, fail-closed)
#   pg_restore, psql (PostgreSQL client tools >= server major), a reachable
#   scratch instance (local Postgres, container, or disposable cloud database).
#
# USAGE
#   powershell -File scripts/backup/restore-rehearsal.ps1 `
#       -BundleDir "C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261019-120000-live" `
#       -TargetHost localhost [-Port 5432] [-User postgres] [-Database my_scratch] `
#       [-SkipHashCheck] [-AllowDrift] [-BaselinePath <captured-baseline.json>] `
#       [-ExcludeExtension pg_cron,pg_net,supabase_vault]
#   automation: set PGPASSWORD and add -UseEnvironmentPassword to skip the prompt.
#
# -ExcludeExtension is for platform-only extensions that cannot be installed on
# the rehearsal host (they are not part of the application schema). It writes a
# filtered pg_restore TOC and skips the extension + its config-data entries.
# The exclusion is recorded in the evidence JSON; parity still verifies every
# application table, policy, function and migration row.
#
# EXIT: 0 = restore + parity PASS (or drift allowed); 1 = restore/parity FAIL; 2 = setup/guard error.
# =============================================================================
param(
    [Parameter(Mandatory = $true)][string]$BundleDir,
    [Parameter(Mandatory = $true)][string]$TargetHost,
    [int]$Port = 5432,
    [string]$User = "postgres",
    [string]$Database = "",
    [switch]$SkipHashCheck,
    [switch]$AllowDrift,
    [string]$BaselinePath = "",
    [string[]]$ExcludeExtension = @(),
    [switch]$UseEnvironmentPassword
)

$ErrorActionPreference = "Stop"
$PROD_REF = "gntpxffonjvnvadjclpl"
# $PSScriptRoot can be empty in some -File invocations; resolve robustly.
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }

if ($TargetHost -match $PROD_REF) {
    Write-Host "GUARD: target host '$TargetHost' is the PRODUCTION project ($PROD_REF)." -ForegroundColor Red
    Write-Host "A restore rehearsal must never target production. Aborting (exit 2)."
    exit 2
}
if (-not (Test-Path $BundleDir)) { Write-Host "FAIL: bundle dir not found: $BundleDir"; exit 2 }
$dump = Get-ChildItem $BundleDir -Filter *.dump -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $dump) { Write-Host "FAIL: no *.dump file found in $BundleDir"; exit 2 }

foreach ($tool in 'pg_restore', 'psql') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Host "FAIL: $tool not found on PATH (install PostgreSQL client tools 15+)."
        Write-Host "      (Supabase CLI 'db dump/restore' paths additionally require Docker/Podman on this host.)"
        exit 2
    }
}

if (-not $Database) { $Database = "wti_rehearsal_" + (Get-Date -Format "yyyyMMdd_HHmmss") }

# 1. Hash verification against the backup README (if it carries a SHA-256).
$hash = (Get-FileHash $dump.FullName -Algorithm SHA256).Hash.ToLower()
$readme = Join-Path $BundleDir "README.md"
$hashVerified = $false
if ((Test-Path $readme) -and -not $SkipHashCheck) {
    $declared = Select-String -Path $readme -Pattern 'SHA-256\s*:\s*([0-9a-fA-F]{64})' | Select-Object -First 1
    if ($declared) {
        $declaredHash = $declared.Matches[0].Groups[1].Value.ToLower()
        if ($declaredHash -ne $hash) {
            Write-Host "FAIL: README SHA-256 does not match the dump file (README $declaredHash vs actual $hash)."
            exit 1
        }
        $hashVerified = $true
        Write-Host "PASS: dump SHA-256 matches README ($hash)."
    } else {
        Write-Host "WARN: README has no SHA-256 line - hash computed but not cross-checked."
    }
} else {
    Write-Host "WARN: hash cross-check skipped (-SkipHashCheck or no README.md)."
}
Write-Host "Dump : $($dump.FullName)"
Write-Host "SHA  : $hash"

# 2. TOC sanity (same >=100-entry gate as new-verified-backup.ps1).
$tocLines = (& pg_restore -l $dump.FullName | Measure-Object -Line).Lines
if ($tocLines -lt 100) { Write-Host "FAIL: pg_restore -l returned only $tocLines entries - dump looks wrong."; exit 1 }
Write-Host "TOC  : $tocLines entries."

# Optional platform-extension exclusion: build a filtered TOC list so the
# rehearsal can run on a host without pg_cron/pg_net/supabase_vault.
$tocListPath = ""
$excludedTocEntries = 0
$excludeSet = @{}
if ($ExcludeExtension.Count -gt 0) {
    foreach ($name in $ExcludeExtension) {
        # -File binding can deliver "a,b,c" as one string; accept both forms.
        foreach ($part in ("$name" -split ',')) {
            $trimmed = $part.Trim()
            if ($trimmed) { $excludeSet[$trimmed.ToLower()] = $true }
        }
    }
    # Extension -> schema that only exists because the extension creates it.
    $extensionDataSchemas = @{ 'pg_cron' = 'cron'; 'pg_net' = 'net'; 'supabase_vault' = 'vault' }
    $tocListPath = Join-Path $BundleDir ("restore-toc-filtered-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".list")
    $kept = New-Object System.Collections.Generic.List[string]
    foreach ($line in (& pg_restore -l $dump.FullName)) {
        $drop = $false
        foreach ($name in $excludeSet.Keys) {
            $escaped = [regex]::Escape($name)
            if ($line -match "EXTENSION - $escaped(\s|$)") { $drop = $true }
            if ($line -match "COMMENT - EXTENSION $escaped(\s|$)") { $drop = $true }
            if ($extensionDataSchemas.ContainsKey($name)) {
                $schema = [regex]::Escape($extensionDataSchemas[$name])
                if ($line -match "(TABLE DATA|SEQUENCE SET) $schema ") { $drop = $true }
            }
        }
        if ($drop) { $excludedTocEntries++ } else { $kept.Add($line) }
    }
    if ($kept.Count -lt 100) { Write-Host "FAIL: filtered TOC has only $($kept.Count) entries - refusing."; exit 1 }
    [IO.File]::WriteAllLines($tocListPath, $kept)
    Write-Host "TOC filter: excluding $excludedTocEntries entries for: $($ExcludeExtension -join ', ')"
    Write-Host "Filtered TOC: $tocListPath"
}

# 3. Single password acquisition (interactive prompt, or session PGPASSWORD with
#    -UseEnvironmentPassword); reused by the parity step via the environment.
if ($UseEnvironmentPassword) {
    if (-not $env:PGPASSWORD) {
        Write-Host "FAIL: -UseEnvironmentPassword was set but PGPASSWORD is empty in this session."
        exit 2
    }
    Write-Host "Using PGPASSWORD from the current session (no prompt)."
} else {
    $secure = Read-Host -Prompt "Password for $User@$TargetHost (never written to disk)" -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

$restoreExit = 1
$parityExit = 1
$errLog = Join-Path $BundleDir ("restore-errors-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
try {
    # 4. REFUSE to touch an existing database.
    $exists = & psql -h $TargetHost -p $Port -U $User -d postgres -At -q --no-psqlrc `
        -c "select 1 from pg_database where datname = '$Database'"
    if ($LASTEXITCODE -ne 0) { throw "could not query pg_database on $TargetHost (check host/port/credentials)" }
    if ("$exists".Trim() -eq "1") {
        Write-Host "GUARD: database '$Database' already exists on $TargetHost - refusing to overwrite it."
        Write-Host "Re-run with -Database <unused-name>, or drop the scratch database manually first."
        exit 2
    }

    Write-Host "Creating scratch database '$Database' ..."
    & psql -h $TargetHost -p $Port -U $User -d postgres -q --no-psqlrc -c "create database `"$Database`""
    if ($LASTEXITCODE -ne 0) { throw "create database failed (exit $LASTEXITCODE)" }

    Write-Host "Restoring $($dump.Name) -> $Database ..."
    if ($tocListPath) {
        & pg_restore --no-owner --no-privileges -h $TargetHost -p $Port -U $User -d $Database -L $tocListPath $dump.FullName 2> $errLog
    } else {
        & pg_restore --no-owner --no-privileges -h $TargetHost -p $Port -U $User -d $Database $dump.FullName 2> $errLog
    }
    $restoreExit = $LASTEXITCODE
    $errCount = (Select-String -Path $errLog -Pattern '\berror\b' -ErrorAction SilentlyContinue | Measure-Object).Count
    Write-Host "pg_restore exit=$restoreExit  error-lines=$errCount  log=$errLog"
    if ($restoreExit -ne 0) { Write-Host "FAIL: pg_restore reported errors - inspect $errLog."; exit 1 }

    # 5. Parity verification against the committed baseline (same process; env password reused).
    # Hashtable splatting: PS 5.1 array splatting passes elements positionally, not as -Name/value pairs.
    $parityParams = @{
        PsqlHost               = $TargetHost
        Port                   = $Port
        User                   = $User
        Database               = $Database
        UseEnvironmentPassword = $true
    }
    if ($AllowDrift) { $parityParams['AllowDrift'] = $true }
    if ($BaselinePath) { $parityParams['BaselinePath'] = $BaselinePath }
    & (Join-Path $ScriptDir "verify-restore-parity.ps1") @parityParams
    $parityExit = $LASTEXITCODE
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

    # Machine-readable rehearsal evidence (value-free: names, hashes, codes only).
    $evidence = [ordered]@{
        generated_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        script           = 'restore-rehearsal.ps1'
        bundle_dir       = $BundleDir
        dump_file        = $dump.Name
        dump_sha256      = $hash
        hash_verified    = $hashVerified
        toc_entries      = $tocLines
        excluded_extensions = @($excludeSet.Keys)
        excluded_toc_entries = $excludedTocEntries
        filtered_toc     = $tocListPath
        target_host      = $TargetHost
        scratch_database = $Database
        restore_exit     = $restoreExit
        parity_exit      = $parityExit
        parity_baseline  = $(if ($BaselinePath) { $BaselinePath } else { 'scripts/backup/restore-parity-baseline.json' })
        allow_drift      = [bool]$AllowDrift
    }
    $evidencePath = Join-Path $BundleDir ("rehearsal-evidence-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".json")
    ($evidence | ConvertTo-Json) | Set-Content -Path $evidencePath -Encoding utf8
    Write-Host "Evidence written: $evidencePath"
}

if ($parityExit -eq 0) {
    Write-Host "REHEARSAL PASS: restore + parity verified." -ForegroundColor Green
    exit 0
}
Write-Host "REHEARSAL FAIL: parity verification did not pass (exit $parityExit)." -ForegroundColor Red
exit 1
