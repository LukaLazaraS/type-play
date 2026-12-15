# Runs an exported Windows game (apps/server/README.md "Windows export"): starts the .exe behind the windows already
# open (it never takes the focus: input goes to its window as window messages), takes a picture of its window after it
# loads, sends a click in the middle and Space, presses keys for a few seconds, takes a second picture, then asks the
# window to close (WM_CLOSE, what the X button sends) and reports the exit code. Prints one line of JSON.
#   powershell -NoProfile -ExecutionPolicy Bypass -File windows-run-check.ps1 -Exe <game.exe> -Out <folder> [-Keys Space,Right] [-Fullscreen] [-Resize]
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Keys = "Space",
  [int]$LoadSeconds = 6,
  [int]$PlaySeconds = 4,
  [switch]$Fullscreen,
  [switch]$Resize
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class W {
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
[void][W]::SetProcessDPIAware()
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$VK = @{ Space = 0x20; Enter = 0x0D; Left = 0x25; Up = 0x26; Right = 0x27; Down = 0x28; F11 = 0x7A; Escape = 0x1B; A = 0x41; D = 0x44; W = 0x57; S = 0x53 }
function Key([IntPtr]$h, [string]$name, [int]$holdMs = 120) {
  $vk = $VK[$name]
  [void][W]::PostMessage($h, 0x0100, [IntPtr]$vk, [IntPtr]1)            # WM_KEYDOWN
  Start-Sleep -Milliseconds $holdMs
  [void][W]::PostMessage($h, 0x0101, [IntPtr]$vk, [IntPtr]0xC0000001)   # WM_KEYUP
}
function Click([IntPtr]$h, [int]$x, [int]$y) {
  $lp = [IntPtr](($y -shl 16) -bor ($x -band 0xFFFF))
  [void][W]::PostMessage($h, 0x0200, [IntPtr]0, $lp)   # WM_MOUSEMOVE
  [void][W]::PostMessage($h, 0x0201, [IntPtr]1, $lp)   # WM_LBUTTONDOWN
  Start-Sleep -Milliseconds 90
  [void][W]::PostMessage($h, 0x0202, [IntPtr]0, $lp)   # WM_LBUTTONUP
}
function Shot([IntPtr]$h, [string]$file) {
  $r = New-Object W+RECT
  [void][W]::GetWindowRect($h, [ref]$r)
  $w = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $dc = $g.GetHdc()
  [void][W]::PrintWindow($h, $dc, 2)   # PW_RENDERFULLCONTENT: the window's own pixels, even behind others
  $g.ReleaseHdc($dc); $g.Dispose()
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  # How different two pictures are is read from a small copy (16x16 mean colours).
  $small = New-Object System.Drawing.Bitmap $bmp, 16, 16
  $px = @(); for ($y = 0; $y -lt 16; $y++) { for ($x = 0; $x -lt 16; $x++) { $c = $small.GetPixel($x, $y); $px += ($c.R + $c.G + $c.B) } }
  $small.Dispose(); $bmp.Dispose()
  return @{ width = $w; height = $hh; px = $px }
}

$t0 = Get-Date
$p = Start-Process -FilePath $Exe -PassThru -WindowStyle Normal
$p.PriorityClass = "BelowNormal"
$h = [IntPtr]::Zero
for ($i = 0; $i -lt 100 -and $h -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 200; $p.Refresh(); $h = $p.MainWindowHandle }
if ($h -eq [IntPtr]::Zero) { if (-not $p.HasExited) { $p.Kill() }; Write-Output (@{ ok = $false; error = "no window" } | ConvertTo-Json -Compress); exit 1 }
Start-Sleep -Seconds $LoadSeconds
$cr = New-Object W+RECT; [void][W]::GetClientRect($h, [ref]$cr)
$client = @{ width = $cr.Right; height = $cr.Bottom }
$a = Shot $h (Join-Path $Out "1-start.png")
Click $h ([int]($cr.Right / 2)) ([int]($cr.Bottom * 0.55))
Key $h "Space"
$keyList = $Keys.Split(",")
$until = (Get-Date).AddSeconds($PlaySeconds)
$n = 0
while ((Get-Date) -lt $until) { Key $h $keyList[$n % $keyList.Count] 160; Start-Sleep -Milliseconds 250; $n++ }
$b = Shot $h (Join-Path $Out "2-playing.png")
$full = $null
if ($Fullscreen) {
  Key $h "F11"; Start-Sleep -Seconds 2
  $fr = New-Object W+RECT; [void][W]::GetWindowRect($h, [ref]$fr)
  $full = @{ width = $fr.Right - $fr.Left; height = $fr.Bottom - $fr.Top }
  [void](Shot $h (Join-Path $Out "3-fullscreen.png"))
  Key $h "F11"; Start-Sleep -Seconds 1
}
$resized = $null
if ($Resize) {
  # A drag of the window's corner, as SetWindowPos (no move, no z-order change, no activation): 960x640 outside.
  [void][W]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, 960, 640, 0x0002 -bor 0x0004 -bor 0x0010)
  Start-Sleep -Seconds 1
  $rr = New-Object W+RECT; [void][W]::GetClientRect($h, [ref]$rr)
  $resized = @{ width = $rr.Right; height = $rr.Bottom }
  [void](Shot $h (Join-Path $Out "4-resized.png"))
}
$diff = 0; for ($i = 0; $i -lt 256; $i++) { $diff += [Math]::Abs($a.px[$i] - $b.px[$i]) }
$diff = [Math]::Round($diff / 256 / 3, 1)
[void][W]::PostMessage($h, 0x0010, [IntPtr]0, [IntPtr]0)   # WM_CLOSE
$exited = $p.WaitForExit(15000)
if (-not $exited) { $p.Kill(); $code = $null } else { $code = $p.ExitCode }
$res = @{ ok = ($exited -and $code -eq 0 -and $diff -gt 2); exitCode = $code; window = @{ width = $a.width; height = $a.height }; client = $client; fullscreen = $full; resized = $resized; inputChange = $diff; keys = $n; seconds = [Math]::Round(((Get-Date) - $t0).TotalSeconds, 1) }
Write-Output ($res | ConvertTo-Json -Compress)
if ($res.ok) { exit 0 } else { exit 1 }
