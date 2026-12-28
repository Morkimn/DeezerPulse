$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class TrayNative {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool DestroyIcon(IntPtr hIcon);
}
"@

[System.Windows.Forms.Application]::EnableVisualStyles()

function New-MusicIcon([System.Drawing.Color]$bgColor) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $bgBrush = New-Object System.Drawing.SolidBrush($bgColor)
  $g.FillEllipse($bgBrush, 1, 1, 30, 30)

  $fgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $fgPen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2.6)
  $fgPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $fgPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

  $g.FillEllipse($fgBrush, 8, 19, 7, 6)
  $g.FillEllipse($fgBrush, 18, 17, 7, 6)
  $g.DrawLine($fgPen, 14, 21, 14, 9)
  $g.DrawLine($fgPen, 24, 19, 24, 7)
  $g.DrawLine($fgPen, 14, 9, 24, 7)

  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon).Clone()
  [void][TrayNative]::DestroyIcon($hIcon)

  $fgPen.Dispose()
  $fgBrush.Dispose()
  $bgBrush.Dispose()
  $g.Dispose()
  $bmp.Dispose()
  return $icon
}

function Send-Command([hashtable]$payload) {
  try {
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  } catch {}
}

$activeIcon = New-MusicIcon ([System.Drawing.Color]::FromArgb(162, 56, 255))
$disabledIcon = New-MusicIcon ([System.Drawing.Color]::FromArgb(110, 106, 118))

$syncControl = New-Object System.Windows.Forms.Control
$null = $syncControl.Handle

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Better Deezer RPC — Запуск...'
$statusItem.Enabled = $false

$trackItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Нет активного трека'
$trackItem.Enabled = $false

$enabledItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Включить Discord RPC'
$enabledItem.Checked = $true
$enabledItem.Add_Click({ Send-Command @{ action = 'toggleEnabled' } })

$displayMenu = New-Object System.Windows.Forms.ToolStripMenuItem 'Под никнеймом'
$displayArtist = New-Object System.Windows.Forms.ToolStripMenuItem 'Исполнитель'
$displayTrack = New-Object System.Windows.Forms.ToolStripMenuItem 'Название трека'
$displayApp = New-Object System.Windows.Forms.ToolStripMenuItem 'Приложение'
$displayArtist.Add_Click({ Send-Command @{ action = 'setStatusDisplay'; value = 'artist' } })
$displayTrack.Add_Click({ Send-Command @{ action = 'setStatusDisplay'; value = 'track' } })
$displayApp.Add_Click({ Send-Command @{ action = 'setStatusDisplay'; value = 'app' } })
[void]$displayMenu.DropDownItems.AddRange(@($displayArtist, $displayTrack, $displayApp))

$autostartItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Автозапуск с Windows'
$autostartItem.Add_Click({ Send-Command @{ action = 'toggleAutostart' } })

$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Выход'
$quitItem.Add_Click({
  Send-Command @{ action = 'quit' }
  $notifyIcon.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})

[void]$menu.Items.Add($statusItem)
[void]$menu.Items.Add($trackItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($enabledItem)
[void]$menu.Items.Add($displayMenu)
[void]$menu.Items.Add($autostartItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($quitItem)

$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = $activeIcon
$notifyIcon.Text = 'Better Deezer RPC'
$notifyIcon.ContextMenuStrip = $menu
$notifyIcon.Visible = $true

$applyState = {
  param($state)
  $enabled = [bool]$state.enabled
  $enabledItem.Checked = $enabled
  $autostartItem.Checked = [bool]$state.autostart

  $displayArtist.Checked = ($state.statusDisplay -eq 'artist')
  $displayTrack.Checked = ($state.statusDisplay -eq 'track')
  $displayApp.Checked = ($state.statusDisplay -eq 'app')

  $notifyIcon.Icon = if ($enabled) { $activeIcon } else { $disabledIcon }

  if (-not $enabled) {
    $statusItem.Text = 'Discord RPC: Выключено'
  } elseif ($state.discordConnected) {
    $statusItem.Text = if ($state.mediaStatus -eq 'Paused') { 'Discord RPC: На паузе' } elseif ($state.mediaStatus -eq 'Playing') { 'Discord RPC: Подключено' } else { 'Discord RPC: Ожидание трека' }
  } else {
    $statusItem.Text = 'Discord RPC: Ожидание Discord'
  }

  $trackText = 'Нет активного трека'
  if ($state.track -and $state.track.title) {
    $prefix = if ($state.mediaStatus -eq 'Paused') { '⏸ ' } else { '♪ ' }
    $label = if ($state.track.artist) { "$($state.track.artist) — $($state.track.title)" } else { "$($state.track.title)" }
    if ($label.Length -gt 52) { $label = $label.Substring(0, 51) + '…' }
    $trackText = "$prefix$label"
  }
  $trackItem.Text = $trackText

  $tip = if ($state.track -and $state.track.title -and $enabled) {
    if ($state.track.artist) { "Deezer: $($state.track.artist) — $($state.track.title)" } else { "Deezer: $($state.track.title)" }
  } elseif (-not $enabled) {
    'Better Deezer RPC (выкл.)'
  } else {
    'Better Deezer RPC'
  }
  if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 62) + '…' }
  $notifyIcon.Text = $tip
}

$readerThread = New-Object System.Threading.Thread ([System.Threading.ThreadStart]{
  try {
    while ($true) {
      $line = [Console]::In.ReadLine()
      if ($null -eq $line) { break }
      if (-not $line.Trim()) { continue }
      try {
        $parsed = $line | ConvertFrom-Json
        if (-not $syncControl.IsDisposed) {
          $null = $syncControl.BeginInvoke([Action[object]]{ param($s) & $applyState $s }, @($parsed))
        }
      } catch {}
    }
  } catch {} finally {
    if (-not $syncControl.IsDisposed) {
      try {
        $null = $syncControl.BeginInvoke([Action]{
          $notifyIcon.Visible = $false
          [System.Windows.Forms.Application]::Exit()
        })
      } catch {}
    }
  }
})
$readerThread.IsBackground = $true
$readerThread.Start()

try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $notifyIcon.Visible = $false
  $notifyIcon.Dispose()
  $menu.Dispose()
  $activeIcon.Dispose()
  $disabledIcon.Dispose()
  $syncControl.Dispose()
}
