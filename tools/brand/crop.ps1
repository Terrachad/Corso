# Cuts a PNG to its top-left w x h, in place. Used by previews.mjs for phone-sized frames.
param([string]$file, [int]$w, [int]$h)
Add-Type -AssemblyName System.Drawing
$whole = New-Object System.Drawing.Bitmap $file
$cut = $whole.Clone((New-Object System.Drawing.Rectangle 0, 0, $w, $h), $whole.PixelFormat)
$whole.Dispose()
$cut.Save($file)
$cut.Dispose()
