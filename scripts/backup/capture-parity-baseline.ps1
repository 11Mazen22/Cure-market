# =============================================================================
# capture-parity-baseline.ps1
# -----------------------------------------------------------------------------
# Captures a counts-only parity baseline from a live or restored database so a
# restore rehearsal can be diffed against a baseline captured at dump time.
# Emits the SAME schema as the committed reference file
# (scripts/backup/restore-parity-baseline.json), so the output can be passed
# directly to:
#   scripts/backup/verify-restore-parity.ps1 -BaselinePath <captured file>
#
# Requires psql on PATH (the same PostgreSQL client tools B-01 pg_dump/pg_restore
# need). Read-only: only SELECT count queries are executed.
#
# Usage:
#   powershell -File scripts/backup/capture-parity-baseline.ps1 -PsqlHost <host> `
#       [-Port 5432] [-User postgres] [-Database postgres] `
#       [-OutFile scripts/backup/restore-parity-baseline-captured.json]
#   automation: set PGPASSWORD and add -UseEnvironmentPassword to skip the prompt.
#
# Exit codes: 0 = baseline written; 2 = setup error (no psql / query failure).
# The password is prompted as a SecureString and never written to disk.
# =============================================================================
param(
    [Parameter(Mandatory = $true)][string]$PsqlHost,
    [int]$Port = 5432,
    [string]$User = "postgres",
    [string]$Database = "postgres",
    [string]$OutFile = "",
    [switch]$UseEnvironmentPassword
)

$ErrorActionPreference = "Stop"

# $PSScriptRoot is EMPTY while parameter defaults are evaluated under
# `powershell -File` (Windows PowerShell 5.1), so the default path is resolved
# here, in the body, instead.
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $OutFile) { $OutFile = Join-Path $ScriptDir "restore-parity-baseline-captured.json" }

if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    Write-Host "FAIL: psql not found on PATH (install PostgreSQL client tools 15+; B-01 pg_dump needs them anyway)."
    exit 2
}

# Same table list and object counters as the committed reference baseline.
$tables = @(
    'public.orders',
    'public.products',
    'public.profiles',
    'public.prescriptions',
    'public.notifications',
    'public.coupon_redemptions',
    'public.coupon_batches',
    'public.inventory_reservations',
    'public.inventory_state',
    'public.stock_movements',
    'public.driver_locations',
    'public.admin_audit_log',
    'public.return_requests',
    'storage.objects',
    'auth.users'
)

if ($UseEnvironmentPassword) {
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

function Invoke-ScalarQuery([string]$Sql) {
    $rows = & psql -h $PsqlHost -p $Port -U $User -d $Database -At -q --no-psqlrc -c $Sql
    if ($LASTEXITCODE -ne 0) { throw "psql exited with code $LASTEXITCODE" }
    return @($rows)
}

try {
    # Per-table row counts in a single round-trip.
    $union = ($tables | ForEach-Object { "select '$_' as k, count(*)::text as v from $_" }) -join " union all "
    $rows = Invoke-ScalarQuery $union
    $counts = [ordered]@{}
    foreach ($line in $rows) {
        $parts = "$line" -split '\|', 2
        if ($parts.Count -eq 2) { $counts[$parts[0]] = [long]$parts[1] }
    }
    if ($counts.Count -ne $tables.Count) {
        throw ("baseline incomplete: expected {0} table counts, got {1}" -f $tables.Count, $counts.Count)
    }

    # Object counters (policies / functions / tables / migrations).
    $objSql = @"
select 'policies' as k, count(*)::text as v from pg_policies where schemaname in ('public','storage')
union all select 'functions', count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
union all select 'tables', count(*)::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
union all select 'migrations', count(*)::text from supabase_migrations.schema_migrations
"@
    $objRows = Invoke-ScalarQuery $objSql
    $obj = @{}
    foreach ($line in $objRows) {
        $parts = "$line" -split '\|', 2
        if ($parts.Count -eq 2) { $obj[$parts[0]] = [long]$parts[1] }
    }
    foreach ($k in @('policies', 'functions', 'tables', 'migrations')) {
        if (-not $obj.ContainsKey($k)) { throw "missing object counter: $k" }
    }

    # Join scalar output: a single-line psql result is unrolled to a string by
    # the function return, and indexing a string with [0] would take one DIGIT.
    $sizeRaw = Invoke-ScalarQuery "select pg_database_size(current_database())::text"
    $size = [long](("" + ($sizeRaw -join '')).Trim())

    $baseline = [ordered]@{
        schema_version      = 1
        captured_at_utc     = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')
        captured_via        = 'psql capture (counts only; no row data)'
        project_ref         = 'captured-via-psql'
        database_size_bytes = $size
        tables              = $counts
        objects             = [ordered]@{
            policies_public_and_storage = $obj['policies']
            functions_public_schema     = $obj['functions']
            public_base_tables          = $obj['tables']
            applied_migrations          = $obj['migrations']
        }
        notes               = @(
            'Captured read-only via psql; counts only - no row data, PII, or secrets.',
            'Capture this baseline as close to the pg_dump as possible; live counts drift between capture and dump.',
            'Compare the restored instance with verify-restore-parity.ps1 -BaselinePath <this file>.'
        )
    }

    $json = $baseline | ConvertTo-Json -Depth 5
    [IO.File]::WriteAllText($OutFile, $json, [System.Text.UTF8Encoding]::new($false))
}
finally {
    if (-not $UseEnvironmentPassword) {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
}

Write-Host "PASS: parity baseline written to $OutFile"
Write-Host "Compare a restored instance with:"
Write-Host ("  powershell -File scripts/backup/verify-restore-parity.ps1 -PsqlHost <restored-host> -BaselinePath `"{0}`"" -f $OutFile)
exit 0
