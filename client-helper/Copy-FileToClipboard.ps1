param([Parameter(Mandatory = $true)][string]$CopyUri)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

try {
    $parsed = [Uri]$CopyUri
    if ($parsed.Scheme -ne 'knowledgewarehouse-copy' -or $parsed.Host -ne 'copy') {
        throw '复制请求地址无效'
    }
    $token = $parsed.AbsolutePath.TrimStart('/')
    $nameMatch = [Regex]::Match($parsed.Query, '^\?name=([^&]+)$')
    if ($token -notmatch '^[A-Za-z0-9._-]+$' -or -not $nameMatch.Success) {
        throw '复制请求参数无效'
    }
    $filename = [Uri]::UnescapeDataString($nameMatch.Groups[1].Value)
    if ([string]::IsNullOrWhiteSpace($filename) -or
        $filename -ne [IO.Path]::GetFileName($filename) -or
        $filename.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) {
        throw '文件名无效'
    }

    $cacheRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'KnowledgeWarehouse\ClipboardFiles'))
    [IO.Directory]::CreateDirectory($cacheRoot) | Out-Null
    $cachePrefix = $cacheRoot.TrimEnd('\') + '\'
    foreach ($folder in Get-ChildItem -LiteralPath $cacheRoot -Directory) {
        $resolved = [IO.Path]::GetFullPath($folder.FullName)
        if ($folder.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddDays(-7) -and
            $resolved.StartsWith($cachePrefix, [StringComparison]::OrdinalIgnoreCase)) {
            try { Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop } catch { }
        }
    }

    $folderPath = Join-Path $cacheRoot ([Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($folderPath) | Out-Null
    $filePath = Join-Path $folderPath $filename
    $request = [Net.HttpWebRequest]::Create('http://10.18.4.11:8088/api/file-copy/download')
    $request.Method = 'GET'
    $request.Timeout = 60000
    $request.ReadWriteTimeout = 60000
    $request.Headers.Add('X-File-Copy-Token', $token)
    $response = $request.GetResponse()
    try {
        $source = $response.GetResponseStream()
        $target = [IO.File]::Create($filePath)
        try { $source.CopyTo($target) }
        finally { $target.Dispose(); $source.Dispose() }
    } finally { $response.Close() }

    $fileList = New-Object System.Collections.Specialized.StringCollection
    [void]$fileList.Add($filePath)
    $copied = $false
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try { [System.Windows.Forms.Clipboard]::SetFileDropList($fileList); $copied = $true; break }
        catch { Start-Sleep -Milliseconds 200 }
    }
    if (-not $copied) { throw '系统剪贴板正被其他程序占用' }

    $notice = New-Object System.Windows.Forms.NotifyIcon
    try {
        $notice.Icon = [System.Drawing.SystemIcons]::Information
        $notice.Visible = $true
        $notice.BalloonTipTitle = '文件已复制'
        $notice.BalloonTipText = "在聊天窗口按 Ctrl+V 即可发送 $filename"
        $notice.ShowBalloonTip(3000)
        Start-Sleep -Milliseconds 1600
    } finally { $notice.Dispose() }
} catch {
    [System.Windows.Forms.MessageBox]::Show("复制文件失败：$($_.Exception.Message)", '运维知识工作台') | Out-Null
    exit 1
}
