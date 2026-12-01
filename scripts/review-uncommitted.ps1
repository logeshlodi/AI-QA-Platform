# Review uncommitted work before committing: see scripts/ai-kit/review-uncommitted.mjs.
# Usage: .\scripts\review-uncommitted.ps1 [-Model]
param([switch]$Model)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$extra = @()
if ($Model) { $extra += '--model' }
node scripts/ai-kit/review-uncommitted.mjs @extra
exit $LASTEXITCODE
