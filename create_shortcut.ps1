param([Parameter(Mandatory = $true)][string]$Target)

if (-not (Test-Path $Target)) { Write-Error "App not found: $Target"; exit 1 }

$name  = "RakAset"
$shell = New-Object -ComObject WScript.Shell
$links = @(
    (Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"),  # Start Menu
    (Join-Path ([Environment]::GetFolderPath('Desktop'))  "$name.lnk")   # Desktop
)

foreach ($path in $links) {
    $lnk = $shell.CreateShortcut($path)
    $lnk.TargetPath       = $Target
    $lnk.WorkingDirectory = Split-Path $Target
    $lnk.IconLocation     = Join-Path (Split-Path $Target) "resources\app\assets\icon.ico"
    $lnk.Description      = "Browse VFX, sound effects and music and drag them into your editor"
    $lnk.Save()
    Write-Host "    created $path"
}
