# Klima-Radar: lädt die von Claude geschriebene Tageslage zu GitHub hoch.
# Wird von der Windows-Aufgabe "Klima-Radar Tageslage hochladen" ausgeführt.
$ErrorActionPreference = "Continue"
$repo = "C:\Users\mac00\code\klima"
$log  = Join-Path $repo "setup\publish.log"
Set-Location $repo

function Log($msg) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg" | Out-File -FilePath $log -Append -Encoding utf8 }

Log "Start"
git pull --rebase --autostash origin main 2>&1 | ForEach-Object { Log $_ }
git add data/curated.json data/curated data/budget.json 2>&1 | ForEach-Object { Log $_ }
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
    Log "Keine neue Tageslage."
} else {
    $d = Get-Date -Format "yyyy-MM-dd"
    git commit -m "Tageslage $d" 2>&1 | ForEach-Object { Log $_ }
    git push origin main 2>&1 | ForEach-Object { Log $_ }
    Log "Hochgeladen."
}
# Log klein halten
if ((Get-Item $log).Length -gt 200KB) { Get-Content $log -Tail 300 | Set-Content $log -Encoding utf8 }
