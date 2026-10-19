# =============================================================================
# bootstrap-staging.ps1 - one-command staging bring-up (operator-run, STAGING ONLY)
#
# STATUS: PREPARED - parse-checked and guard-tested; never executed (no staging
# environment exists; B-02 open).
#
# WHAT IT DOES
#   1. links the CLI to the given staging project (password via env, not argv)
#   2. `supabase db push --linked --skip-vault`  (applies ALL local migrations)
#   3. optional: `supabase functions deploy --use-api` (server-side bundling -
#      works WITHOUT Docker on this host)
#   4. prints the exact next commands (fixtures, smoke probe, journey harness)
#   The pre-existing link state (supabase/.temp) is preserved and restored.
#
# GUARDS
#   * hard-denies the PRODUCTION project ref gntpxffonjvnvadjclpl
#   * the unclassified ambient project qvfywwpoktmbjsunqizr ("supabase-red-garden")
#     is denied unless its use is explicitly approved with -ApproveAmbientProject
#   * -DryRun prints every command without executing anything
#
# USAGE (operator, after deciding the staging project)
#   powershell -File scripts/staging/bootstrap-staging.ps1 -StagingRef <ref> [-DeployFunctions] [-DryRun]
#
# EXIT: 0 = success (or dry-run); 1 = a step failed; 2 = guard/setup error.
# =============================================================================
param(
    [Parameter(Mandatory = $true)][string]$StagingRef,
    [switch]$DeployFunctions,
    [switch]$DryRun,
    [switch]$ApproveAmbientProject
)

$ErrorActionPreference = "Stop"
$PROD_REF = "gntpxffonjvnvadjclpl"
$AMBIENT_REF = "qvfywwpoktmbjsunqizr"
# $PSScriptRoot can be empty in some -File invocations; resolve robustly.
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }

if ($StagingRef -eq $PROD_REF) {
    Write-Host "GUARD: $StagingRef is the PRODUCTION project. Refusing to bootstrap staging onto it (exit 2)." -ForegroundColor Red
    exit 2
}
if ($StagingRef -eq $AMBIENT_REF -and -not $ApproveAmbientProject) {
    Write-Host "GUARD: $StagingRef is the unclassified ambient project 'supabase-red-garden'." -ForegroundColor Red
    Write-Host "Its purpose/ownership is unconfirmed (Vercel-integration org). If the operator has"
    Write-Host "explicitly approved repurposing it as the program staging environment, re-run with"
    Write-Host "-ApproveAmbientProject. Otherwise create/designate a dedicated staging project first."
    exit 2
}
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
    Write-Host "FAIL: supabase CLI not found on PATH."
    exit 2
}

$repoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
$tempDir = Join-Path $repoRoot "supabase\.temp"
$tempBackup = Join-Path $env:TEMP ("wti-temp-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
$tempExisted = Test-Path $tempDir

Write-Host "bootstrap-staging - ref: $StagingRef  repo: $repoRoot"
Write-Host "dry-run: $DryRun   deploy functions: $DeployFunctions   pre-existing .temp: $tempExisted"

$steps = @()
$steps += "supabase link --project-ref $StagingRef        # password from SUPABASE_DB_PASSWORD env"
$steps += "supabase db push --linked --skip-vault        # applies all local migrations (incl. SEC-012/014, branch phase-1, capture, eligibility repair)"
if ($DeployFunctions) { $steps += "supabase functions deploy --use-api           # all local functions, no Docker needed" }

if ($DryRun) {
    Write-Host ""
    Write-Host "DRY RUN - commands that WOULD execute (no sources modified, no network calls):"
    foreach ($s in $steps) { Write-Host "  $s" }
    Write-Host ""
    Write-Host "Then (operator): seed fixtures via the staging SQL editor, create the 5 test accounts,"
    Write-Host "and run: node scripts/staging/staging-smoke.mjs ; node scripts/journeys/run-journeys.mjs"
    exit 0
}

$secure = Read-Host -Prompt "Staging DB password for $StagingRef (never written to disk)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
$env:SUPABASE_DB_PASSWORD = $plain
$env:PGPASSWORD = $plain
$plain = $null

Push-Location $repoRoot
try {
    if ($tempExisted) {
        Move-Item -Path $tempDir -Destination $tempBackup -Force
        Write-Host "Preserved existing supabase/.temp -> $tempBackup"
    }

    Write-Host ""
    Write-Host "[1/3] supabase link --project-ref $StagingRef"
    & supabase link --project-ref $StagingRef
    if ($LASTEXITCODE -ne 0) { throw "supabase link failed (exit $LASTEXITCODE)" }

    Write-Host ""
    Write-Host "[2/3] supabase db push --linked --skip-vault"
    & supabase db push --linked --skip-vault
    if ($LASTEXITCODE -ne 0) { throw "supabase db push failed (exit $LASTEXITCODE)" }

    if ($DeployFunctions) {
        Write-Host ""
        Write-Host "[3/3] supabase functions deploy --use-api (all local functions)"
        & supabase functions deploy --use-api
        if ($LASTEXITCODE -ne 0) { throw "supabase functions deploy failed (exit $LASTEXITCODE)" }
    } else {
        Write-Host ""
        Write-Host "[3/3] functions deploy skipped (pass -DeployFunctions to deploy with --use-api)"
    }
}
finally {
    Pop-Location
    Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

    # Restore the pre-existing link state so nothing about the workstation changes.
    if (Test-Path $tempDir) { Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue }
    if ($tempExisted -and (Test-Path $tempBackup)) {
        Move-Item -Path $tempBackup -Destination $tempDir -Force
        Write-Host "Restored pre-existing supabase/.temp from $tempBackup"
    }
}

Write-Host ""
Write-Host "Bootstrap steps finished. NEXT (operator):" -ForegroundColor Green
Write-Host "  1. Apply supabase/seed/staging_fixtures.sql via the staging SQL editor"
Write-Host "     (it refuses to run unless set_config('wt.target_env','staging',false) is set first)."
Write-Host "  2. Create the 5 synthetic test accounts listed in that file's header."
Write-Host "  3. node scripts/staging/staging-smoke.mjs           (read-only acceptance probe)"
Write-Host "  4. node scripts/journeys/run-journeys.mjs --selftest (harness sanity, no network)"
Write-Host "  5. node scripts/journeys/run-journeys.mjs           (read-only journey pass)"
Write-Host "  6. node scripts/journeys/run-journeys.mjs --mutations  (write journeys, staging only)"
exit 0
