# =============================================================================
# verify-restore-parity.ps1
# Compares a restored database against the committed parity baseline
# (restore-parity-baseline.json). Read-only: runs only SELECT count queries.
#
# Requires psql on PATH and a connection user that can read the listed tables
# (expected: the postgres/owner role of the restored instance).
#
# Usage:
#   powershell -File scripts/backup/verify-restore-parity.ps1 -PsqlHost <host> `
#       [-Port 5432] [-User postgres] [-Database postgres]
#       [-BaselinePath scripts/backup/restore-parity-baseline.json] [-AllowDrift]
#
# Exit codes: 0 = parity (or drift allowed); 1 = mismatch found; 2 = setup error.
# The password is prompted as a SecureString and never written to disk.
# =============================================================================
param(
    [Parameter(Mandatory = $true)][string]$PsqlHost,
    [int]$Port = 5432,
    [string]$User = "postgres",
    [string]$Database = "postgres",
    [string]$BaselinePath = "",
    [switch]$AllowDrift,
    [switch]$UseEnvironmentPassword
)

$ErrorActionPreference = "Stop"

# $PSScriptRoot is EMPTY while parameter defaults are evaluated under
# `powershell -File` (Windows PowerShell 5.1), so the default path is resolved
# here, in the body, instead.
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $BaselinePath) { $BaselinePath = Join-Path $ScriptDir "restore-parity-baseline.json" }

if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    Write-Host "FAIL: psql not found on PATH (install PostgreSQL client tools 15+)."
    exit 2
}
if (-not (Test-Path $BaselinePath)) {
    Write-Host "FAIL: baseline not found: $BaselinePath"
    exit 2
}
$baseline = Get-Content $BaselinePath -Raw | ConvertFrom-Json

function Invoke-ScalarQuery([string]$Sql) {
    $rows = & psql -h $PsqlHost -p $Port -U $User -d $Database -At -q --no-psqlrc -c $Sql
    if ($LASTEXITCODE -ne 0) { throw "psql exited with code $LASTEXITCODE" }
    return @($rows)
}

if ($UseEnvironmentPassword) {
    # Used by restore-rehearsal.ps1: the caller already prompted once and owns
    # cleanup of $env:PGPASSWORD. Fail-closed if it is missing.
    if (-not $env:PGPASSWORD) {
        Write-Host "FAIL: -UseEnvironmentPassword was set but PGPASSWORD is empty in this session."
        exit 2
    }
    Write-Host "Using PGPASSWORD from the current session (no prompt)."
} else {
    $secure = Read-Host -Prompt "Password for $User@$PsqlHost" -AsSecureString
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

$mismatches = @()
$checked = 0

try {
    # Row counts per baseline table (single round-trip).
    $union = ($baseline.tables.PSObject.Properties | ForEach-Object {
        "select '$($_.Name)' as k, count(*)::text as v from $($_.Name)"
    }) -join " union all "
    $rows = Invoke-ScalarQuery $union
    $actual = @{}
    foreach ($line in $rows) {
        $parts = "$line" -split '\|', 2
        if ($parts.Count -eq 2) { $actual[$parts[0]] = [long]$parts[1] }
    }
    foreach ($p in $baseline.tables.PSObject.Properties) {
        $expected = [long]$p.Value
        $got = if ($actual.ContainsKey($p.Name)) { $actual[$p.Name] } else { -1 }
        $checked++
        if ($got -ne $expected) {
            $mismatches += ("{0}: expected {1}, got {2}" -f $p.Name, $expected, $got)
        }
    }

    # Object counts.
    $objSql = @"
select 'policies' as k, count(*)::text as v from pg_policies where schemaname in ('public','storage')
union all select 'functions', count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
union all select 'tables', count(*)::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
union all select 'migrations', count(*)::text from supabase_migrations.schema_migrations
"@
    $objRows = Invoke-ScalarQuery $objSql
    $objActual = @{}
    foreach ($line in $objRows) {
        $parts = "$line" -split '\|', 2
        if ($parts.Count -eq 2) { $objActual[$parts[0]] = [long]$parts[1] }
    }
    $objMap = @{
        'policies'   = 'policies_public_and_storage'
        'functions'  = 'functions_public_schema'
        'tables'     = 'public_base_tables'
        'migrations' = 'applied_migrations'
    }
    foreach ($k in $objMap.Keys) {
        $expected = [long]$baseline.objects.($objMap[$k])
        $got = if ($objActual.ContainsKey($k)) { $objActual[$k] } else { -1 }
        $checked++
        if ($got -ne $expected) {
            $mismatches += ("{0}: expected {1}, got {2}" -f $objMap[$k], $expected, $got)
        }
    }

    # Informational: database size (not a parity gate; physical size varies with restore/vacuum).
    # Join the scalar output: a single-line psql result is unrolled to a string by the
    # function return, and indexing a string with [0] would take one DIGIT.
    $sizeRaw = Invoke-ScalarQuery "select pg_database_size(current_database())::text"
    $size = ("" + ($sizeRaw -join '')).Trim()
    Write-Host ("INFO: restored database size = {0} bytes (baseline {1} bytes; informational only)." -f $size, $baseline.database_size_bytes)
}
finally {
    if (-not $UseEnvironmentPassword) {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        $env:PGPASSWORD = $null
    }
}

Write-Host ("Checked {0} parity items against baseline '{1}'." -f $checked, (Split-Path $BaselinePath -Leaf))
if ($mismatches.Count -eq 0) {
    Write-Host "PARITY PASS: all counts match the committed baseline."
    exit 0
}
Write-Host "PARITY MISMATCHES ($($mismatches.Count)):"
$mismatches | ForEach-Object { Write-Host "  - $_" }
if ($AllowDrift) {
    Write-Host "DRIFT ALLOWED (-AllowDrift): exiting 0. Review each mismatch in the restore rehearsal record."
    exit 0
}
Write-Host "FAIL: resolve mismatches or re-run with -AllowDrift to record intentional drift."
exit 1
