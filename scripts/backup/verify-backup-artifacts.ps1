# =============================================================================
# verify-backup-artifacts.ps1
# Re-verifies the B-01 storage-object archive against its manifest using a
# MULTISET comparison (sha256 + byte length) — stronger than set membership,
# because duplicate-content files cannot mask a missing pair.
#
# Works offline, needs no credentials. Exit code 0 = verified, 1 = mismatch.
#
# Usage:
#   powershell -File scripts/backup/verify-backup-artifacts.ps1
#   powershell -File scripts/backup/verify-backup-artifacts.ps1 -ArchiveDir "C:\...\20261017-151911"
# =============================================================================
param(
    [string]$ArchiveDir = "C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261017-151911",
    [string]$ManifestName = "storage-manifest.json"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ArchiveDir)) {
    Write-Host "FAIL: archive directory not found: $ArchiveDir" -ForegroundColor Red
    exit 1
}

$manifestPath = Join-Path $ArchiveDir $ManifestName
if (-not (Test-Path $manifestPath)) {
    Write-Host "FAIL: manifest not found: $manifestPath" -ForegroundColor Red
    exit 1
}

$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$disk = Get-ChildItem $ArchiveDir -Recurse -File | Where-Object { $_.Name -ne $ManifestName }

$diskEntries = $disk | ForEach-Object {
    $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    "${h}:$($_.Length)"
} | Sort-Object

$manifestEntries = $manifest.objects | ForEach-Object {
    "$($_.sha256.ToLower()):$($_.bytes)"
} | Sort-Object

Write-Host "Archive : $ArchiveDir"
Write-Host "Manifest: generated_at=$($manifest.generated_at)  declared count=$($manifest.count)"
Write-Host "Disk files: $($diskEntries.Count)   Manifest entries: $($manifestEntries.Count)"
Write-Host "Buckets: " (($manifest.objects | Group-Object bucket | ForEach-Object { "$($_.Name)=$($_.Count)" }) -join ", ")

$diskJoined = $diskEntries -join '|'
$manifestJoined = $manifestEntries -join '|'

if ($diskEntries.Count -eq $manifestEntries.Count -and $diskJoined -eq $manifestJoined) {
    Write-Host "PASS: multiset (sha256 + bytes) is an exact match." -ForegroundColor Green
    exit 0
} else {
    $missing = @($manifestEntries | Where-Object { $_ -notin $diskEntries })
    $extra = @($diskEntries | Where-Object { $_ -notin $manifestEntries })
    Write-Host "FAIL: archive does not match manifest." -ForegroundColor Red
    Write-Host "  missing-from-disk: $($missing.Count)  unexpected-on-disk: $($extra.Count)"
    exit 1
}
