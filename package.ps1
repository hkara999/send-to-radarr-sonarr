# Builds the Chrome Web Store ZIP: the extension's own files only, with
# manifest.json at the top level, written to dist/.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = $PSScriptRoot
$files = @('manifest.json', 'background.js', 'shared.js', 'options.html', 'options.js') +
  (Get-ChildItem (Join-Path $root 'icons') -File | ForEach-Object { 'icons/' + $_.Name })

$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "send-to-radarr-sonarr-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath }

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  foreach ($file in $files) {
    $source = Join-Path $root $file
    if (-not (Test-Path $source)) { throw "Missing file: $file" }
    # Entry names must use forward slashes.
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, $file)
  }
}
finally {
  $zip.Dispose()
}
"Wrote $zipPath ($((Get-Item $zipPath).Length) bytes, $($files.Count) files)"
