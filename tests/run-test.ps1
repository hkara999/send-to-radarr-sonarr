param(
  [Parameter(Mandatory)] [string] $Browser,
  [Parameter(Mandatory)] [string] $Script,
  [string] $Extra = '',
  [string] $ExtensionDir = (Split-Path $PSScriptRoot -Parent)
)
# Runs one test script against the extension in a throwaway browser profile, then removes the profile.
$sp = $PSScriptRoot
$prof = Join-Path ([System.IO.Path]::GetTempPath()) 'arr-test-profile'
$port = 9347
if (Test-Path $prof) { Remove-Item -Recurse -Force $prof -Confirm:$false }
$a = @("--user-data-dir=`"$prof`"", "--remote-debugging-port=$port", '--headless=new', '--no-first-run', '--no-default-browser-check',
       '--disable-features=DisableLoadExtensionCommandLineSwitch', "--load-extension=$ExtensionDir", 'about:blank')
$p = Start-Process $Browser -ArgumentList $a -PassThru
"--- $(Split-Path $Browser -Leaf) $((Get-Item $Browser).VersionInfo.ProductVersion): $(Split-Path $Script -Leaf)"
try {
  if ($Extra) { node (Join-Path $sp $Script) $port $Extra } else { node (Join-Path $sp $Script) $port }
  "node exit: $LASTEXITCODE"
}
finally {
  $name = Split-Path $Browser -Leaf
  # Stop only the throwaway browser started above: the processes using its profile folder.
  Get-CimInstance Win32_Process -Filter "Name='$name'" | Where-Object { $_.CommandLine -like "*arr-test-profile*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
  if (-not (Get-CimInstance Win32_Process -Filter "Name='$name'" | Where-Object { $_.CommandLine -like "*arr-test-profile*" })) { Remove-Item -Recurse -Force $prof -Confirm:$false -ErrorAction SilentlyContinue }
  "profile removed: $(-not (Test-Path $prof))"
}
