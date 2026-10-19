# =============================================================================
# verify-drift-evidence.ps1
# -----------------------------------------------------------------------------
# Verifies the integrity of the edge-function deployed-vs-repo drift evidence
# package (session 8, W2; 2026-10-19) by re-hashing every deployed source file
# in `deployed/` and comparing it to `manifest-sha256.txt`.
#
# The evidence directory lives OUTSIDE the repository (backup root):
#   C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\github-replacement-20261019\
#     edge-function-drift-20261019\
#
# Manifest line format (as produced in session 8):
#   <sha256>  <bytes>  <relative-path-under-deployed\>  <STATE>
# where STATE is one of: IDENTICAL | DIFFERS | REMOTE-ONLY.
#
# Read-only. Prints per-file OK / MISMATCH / MISSING plus a summary tally.
# Exit codes:  0 = all manifest entries verified; 1 = mismatch(es)/missing file;
#              2 = manifest not found.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\security\verify-drift-evidence.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\security\verify-drift-evidence.ps1 -EvidenceDir <path>
# =============================================================================

[CmdletBinding()]
param(
    [string]$EvidenceDir = 'C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\github-replacement-20261019\edge-function-drift-20261019'
)

$ErrorActionPreference = 'Stop'

$manifestPath = Join-Path $EvidenceDir 'manifest-sha256.txt'
$deployedRoot = Join-Path $EvidenceDir 'deployed'

if (-not (Test-Path -LiteralPath $manifestPath)) {
    Write-Output ("MANIFEST NOT FOUND: {0}" -f $manifestPath)
    Write-Output 'Refusing to report success without the manifest (fail-closed).'
    exit 2
}

$ok = 0
$mismatch = 0
$missing = 0
$malformed = 0

$lines = @(Get-Content -LiteralPath $manifestPath | Where-Object { $_.Trim().Length -gt 0 })
Write-Output ("Drift evidence: {0}" -f $EvidenceDir)
Write-Output ("Manifest entries: {0}" -f $lines.Count)
Write-Output ''

foreach ($line in $lines) {
    # Split on runs of whitespace; the path itself contains no spaces.
    $parts = @($line.Trim() -split '\s+')
    if ($parts.Count -lt 4) {
        Write-Output ("MALFORMED  {0}" -f $line)
        $malformed++
        continue
    }

    $expectedHash = $parts[0].ToLowerInvariant()
    $expectedSize = [int64]$parts[1]
    $relPath      = $parts[2]
    $state        = $parts[3]

    $filePath = Join-Path $deployedRoot $relPath
    if (-not (Test-Path -LiteralPath $filePath)) {
        Write-Output ("MISSING    {0}  (state={1})" -f $relPath, $state)
        $missing++
        continue
    }

    $fileInfo = Get-Item -LiteralPath $filePath
    $actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $filePath).Hash.ToLowerInvariant()

    if ($actualHash -eq $expectedHash -and $fileInfo.Length -eq $expectedSize) {
        Write-Output ("OK         {0}  (state={1})" -f $relPath, $state)
        $ok++
    }
    else {
        Write-Output ("MISMATCH   {0}  (state={1})" -f $relPath, $state)
        Write-Output ("           expected {0} / {1} bytes" -f $expectedHash, $expectedSize)
        Write-Output ("           actual   {0} / {1} bytes" -f $actualHash, $fileInfo.Length)
        $mismatch++
    }
}

Write-Output ''
Write-Output ("RESULT: verified={0}  mismatch={1}  missing={2}  malformed={3}" -f $ok, $mismatch, $missing, $malformed)

if ($mismatch -gt 0 -or $missing -gt 0 -or $malformed -gt 0) {
    Write-Output 'FAIL: drift evidence package integrity is NOT confirmed.'
    exit 1
}

Write-Output 'PASS: all manifest entries verified (hash + byte length).'
exit 0
