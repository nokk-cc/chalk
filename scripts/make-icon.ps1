# Draws Chalk's icon (the same shapes as src/renderer/assets/chalk.svg) at every size Windows
# asks for, so the taskbar and title bar get a sharp picture instead of a scaled-down one.
# Writes build/icon.ico (Windows) and build/icon.png (other systems).  Run: pwsh scripts/make-icon.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$color = [System.Drawing.ColorTranslator]::FromHtml('#E400F5')

$grow = 47 / 42.0   # the ring's outer radius becomes 47 of the 48 available

function New-Mark([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  $k = $size / 96.0                      # the drawing is 96 units wide, starting at (2, 2)
  $g.ScaleTransform($k, $k)
  $g.TranslateTransform(-2, -2)
  # Chalk's mark is drawn larger than in the sister apps, right out to the edge of the square
  # (the ends of the stroke are cut off by it): the fuchsia reads smaller than their lighter colours.
  $g.TranslateTransform(50, 50); $g.ScaleTransform($grow, $grow); $g.TranslateTransform(-50, -50)
  $brush = New-Object System.Drawing.SolidBrush $color
  $ring = New-Object System.Drawing.Drawing2D.GraphicsPath ([System.Drawing.Drawing2D.FillMode]::Alternate)
  $ring.AddEllipse(8, 8, 84, 84)
  $ring.AddEllipse(22, 22, 56, 56)
  $g.FillPath($brush, $ring)
  $slash = [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF 76, 4), (New-Object System.Drawing.PointF 88, 4),
    (New-Object System.Drawing.PointF 24, 96), (New-Object System.Drawing.PointF 12, 96))
  $g.FillPolygon($brush, $slash)
  $g.Dispose()
  return $bmp
}

# One icon picture as Windows stores it: a bottom-up 32-bit bitmap followed by an (empty) mask.
function Get-IconBitmap([System.Drawing.Bitmap]$bmp) {
  $n = $bmp.Width
  $rect = New-Object System.Drawing.Rectangle 0, 0, $n, $n
  $data = $bmp.LockBits($rect, 'ReadOnly', 'Format32bppArgb')
  $pixels = New-Object byte[] ($n * $n * 4)
  [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $pixels, 0, $pixels.Length)
  $bmp.UnlockBits($data)
  $ms = New-Object System.IO.MemoryStream
  $w = New-Object System.IO.BinaryWriter $ms
  $w.Write([int]40); $w.Write([int]$n); $w.Write([int]($n * 2)); $w.Write([int16]1); $w.Write([int16]32)
  $w.Write([int]0); $w.Write([int]($n * $n * 4)); $w.Write([int]0); $w.Write([int]0); $w.Write([int]0); $w.Write([int]0)
  for ($y = $n - 1; $y -ge 0; $y--) { $w.Write($pixels, $y * $n * 4, $n * 4) }
  $maskRow = [int]([math]::Ceiling($n / 32.0)) * 4
  $w.Write((New-Object byte[] ($maskRow * $n)))
  $w.Flush()
  return ,$ms.ToArray()
}

$sizes = 16, 20, 24, 32, 40, 48, 64, 256
$images = foreach ($s in $sizes) {
  $bmp = New-Mark $s
  if ($s -eq 256) {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Save((Join-Path $root 'build\icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
  } else {
    $bytes = Get-IconBitmap $bmp
  }
  $bmp.Dispose()
  [pscustomobject]@{ Size = $s; Bytes = $bytes }
}

$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([int16]0); $w.Write([int16]1); $w.Write([int16]$images.Count)
$offset = 6 + 16 * $images.Count
foreach ($im in $images) {
  $b = if ($im.Size -ge 256) { 0 } else { $im.Size }
  $w.Write([byte]$b); $w.Write([byte]$b); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]$im.Bytes.Length); $w.Write([int]$offset)
  $offset += $im.Bytes.Length
}
foreach ($im in $images) { $w.Write([byte[]]$im.Bytes) }
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'build\icon.ico'), $out.ToArray())
"icon.ico: $($sizes -join ', ') px, $($out.Length) bytes"
