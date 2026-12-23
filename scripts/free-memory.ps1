# Gives a Windows CI machine its memory back: unloads every model Ollama holds (a model stays loaded
# after its last answer, several GB each) and has Docker's VM drop its file cache. On 22 Dec two loaded
# models left so little that `pnpm install` died with "process out of memory" in two builds in a row.
# A model loads again by itself when it is next asked something. Never fails the build.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\free-memory.ps1

$ollama = 'http://127.0.0.1:11434/api'
$loaded = @()
try { $loaded = @((Invoke-RestMethod "$ollama/ps" -TimeoutSec 5).models | Where-Object { $_ }) }
catch { Write-Host 'Ollama is not running: nothing to unload' }

foreach ($model in $loaded) {
  try {
    $body = @{ model = $model.name; keep_alive = 0 } | ConvertTo-Json
    Invoke-RestMethod "$ollama/generate" -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 60 | Out-Null
    Write-Host "Unloaded $($model.name) from Ollama"
  } catch { Write-Host "Could not unload $($model.name): $_" }
}

# .wslconfig's autoMemoryReclaim then returns the dropped cache to Windows. Quiet when Docker is off.
try { wsl -d docker-desktop -u root sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches' 2>$null } catch {}
if ($loaded.Count) { Start-Sleep -Seconds 5 } # The model's process takes a moment to end.

$os = Get-CimInstance Win32_OperatingSystem
Write-Host ('Free memory: {0:N1} GB of RAM, {1:N1} GB that programs can still ask for (RAM and page file)' -f `
  ($os.FreePhysicalMemory / 1MB), ($os.FreeVirtualMemory / 1MB))
exit 0
