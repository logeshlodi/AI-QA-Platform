# Review uncommitted work before committing: see scripts/ai-kit/review-uncommitted.mjs.
# Usage: .\scripts\review-uncommitted.ps1 [-Staged] [-Model]
#   -Staged  only what `git add` has staged (what the next commit records)
param([switch]$Staged, [switch]$Model)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$extra = @()
if ($Staged) { $extra += '--staged' }
if ($Model) { $extra += '--model' }
node scripts/ai-kit/review-uncommitted.mjs @extra
exit $LASTEXITCODE
