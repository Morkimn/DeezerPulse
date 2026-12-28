param(
  [string]$SourceId = 'com.deezer.deezer-desktop',
  [int]$IntervalMs = 250,
  [switch]$Probe
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$mediaType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
  $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-WinRt($Operation, [type]$ResultType) {
  $task = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
  if (-not $task.Wait(5000)) { throw 'Windows media session request timed out.' }
  $task.GetAwaiter().GetResult()
}

$manager = Wait-WinRt ($managerType::RequestAsync()) $managerType

function Read-DeezerSession {
  $session = $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $SourceId } |
    Sort-Object -Property @{ Expression = {
      $s = [string]$_.GetPlaybackInfo().PlaybackStatus
      if ($s -eq 'Playing') { 2 } elseif ($s -eq 'Paused') { 1 } else { 0 }
    }; Descending = $true } |
    Select-Object -First 1
  if (-not $session) { return @{ status = 'Absent' } }

  $status = [string]$session.GetPlaybackInfo().PlaybackStatus
  if ($status -ne 'Playing' -and $status -ne 'Paused') {
    return @{ status = $status }
  }

  $media = Wait-WinRt ($session.TryGetMediaPropertiesAsync()) $mediaType
  $timeline = $session.GetTimelineProperties()
  $result = @{
    status = $status
    title = [string]$media.Title
    artist = [string]$media.Artist
  }
  if ($media.AlbumTitle) {
    $result.album = [string]$media.AlbumTitle
  }

  if ($timeline) {
    $duration = ($timeline.EndTime - $timeline.StartTime).TotalSeconds
    $rawPosition = ($timeline.Position - $timeline.StartTime).TotalSeconds
    if ($duration -gt 0 -and $duration -le 86400) {
      $result.duration = [Math]::Round($duration, 3)
      if ($rawPosition -ge 0 -and $rawPosition -le $duration) {
        if ($status -eq 'Playing') {
          $age = ([DateTimeOffset]::UtcNow - $timeline.LastUpdatedTime).TotalSeconds
          if ($age -lt 0) { $age = 0 }
          $effective = $rawPosition + $age
          if ($effective -gt $duration) { $effective = $duration }
          $result.position = [Math]::Round($effective, 3)
        } else {
          $result.position = [Math]::Round($rawPosition, 3)
        }
      }
    }
  }
  return $result
}

if ($Probe) {
  [Console]::Out.WriteLine((Read-DeezerSession | ConvertTo-Json -Compress))
  exit
}

if ($IntervalMs -lt 100) { $IntervalMs = 100 }
if ($IntervalMs -gt 5000) { $IntervalMs = 5000 }

$heartbeatMs = 3000
$lastSignature = $null
$lastStartEpoch = $null
$lastPausedPos = $null
$lastEmitMs = 0
$sw = [System.Diagnostics.Stopwatch]::StartNew()

while ($true) {
  try {
    $data = Read-DeezerSession
    $nowMs = $sw.ElapsedMilliseconds
    $nowEpoch = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0

    $sig = "$($data.status)|$($data.title)|$($data.artist)|$($data.album)|$($data.duration)"
    $changed = ($sig -ne $lastSignature)

    if (-not $changed -and $data.status -eq 'Playing' -and $null -ne $data.position) {
      $startEpoch = $nowEpoch - [double]$data.position
      if ($null -eq $lastStartEpoch -or [Math]::Abs($startEpoch - $lastStartEpoch) -gt 1.5) {
        $changed = $true
      }
    } elseif (-not $changed -and $data.status -eq 'Paused' -and $null -ne $data.position) {
      if ($null -eq $lastPausedPos -or [Math]::Abs([double]$data.position - $lastPausedPos) -gt 1.5) {
        $changed = $true
      }
    }

    if ($changed -or ($nowMs - $lastEmitMs) -ge $heartbeatMs) {
      [Console]::Out.WriteLine(($data | ConvertTo-Json -Compress))
      $lastSignature = $sig
      $lastEmitMs = $nowMs
      if ($data.status -eq 'Playing' -and $null -ne $data.position) {
        $lastStartEpoch = $nowEpoch - [double]$data.position
        $lastPausedPos = $null
      } elseif ($data.status -eq 'Paused' -and $null -ne $data.position) {
        $lastPausedPos = [double]$data.position
        $lastStartEpoch = $null
      } else {
        $lastStartEpoch = $null
        $lastPausedPos = $null
      }
    }
  } catch {
    [Console]::Out.WriteLine('{"status":"Unavailable"}')
    $lastSignature = 'Unavailable'
    $lastStartEpoch = $null
    $lastPausedPos = $null
    $lastEmitMs = $sw.ElapsedMilliseconds
  }
  Start-Sleep -Milliseconds $IntervalMs
}
