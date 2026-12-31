$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'Copy-FileToClipboard.ps1'
if (-not (Test-Path -LiteralPath $source)) { throw '找不到复制助手脚本' }

$destinationRoot = Join-Path $env:LOCALAPPDATA 'KnowledgeWarehouse'
New-Item -ItemType Directory -Path $destinationRoot -Force | Out-Null
$destination = Join-Path $destinationRoot 'Copy-FileToClipboard.ps1'
Copy-Item -LiteralPath $source -Destination $destination -Force

$protocol = 'Registry::HKEY_CURRENT_USER\Software\Classes\knowledgewarehouse-copy'
New-Item -Path $protocol -Force | Out-Null
Set-Item -Path $protocol -Value 'URL:Knowledge Warehouse File Copy'
New-ItemProperty -Path $protocol -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
$commandKey = "$protocol\shell\open\command"
New-Item -Path $commandKey -Force | Out-Null
$powershell = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$command = ('"{0}" -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "{1}" "%1"' -f $powershell, $destination)
Set-Item -Path $commandKey -Value $command

Write-Output '复制助手已安装。首次点击网页中的复制文件按钮时，请允许浏览器打开此应用。'
