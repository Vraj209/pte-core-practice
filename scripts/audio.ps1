param(
    [ValidateSet('listening', 'speaking')]
    [string[]]$Bank = @('listening', 'speaking'),
    [switch]$Overwrite
)

# Windows only. Keep source text and PCM samples local, and stream each clip
# straight to the encoder without keeping temporary WAV files on disk.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$output = Join-Path $root 'public/audio'
Add-Type -AssemblyName System.Speech
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
    22050,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono
)
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $synth.SelectVoice('Microsoft Zira Desktop')
    $synth.Rate = 0
    $synth.Volume = 100
    $Bank | ForEach-Object {
        $path = Join-Path $root "src/data/$_.json"
        $questions = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($q in $questions) {
            if ([string]::IsNullOrWhiteSpace($q.audio)) { continue }
            if ($q.id -notmatch '^[a-z0-9_-]+$') { throw "Invalid clip ID $($q.id)" }
            $file = Join-Path $output "$($q.id).mp3"
            if (!$Overwrite -and (Test-Path -LiteralPath $file)) { continue }

            $stream = [System.IO.MemoryStream]::new()
            try {
                $synth.SetOutputToAudioStream($stream, $format)
                $synth.Speak($q.audio)
                $synth.SetOutputToNull()
                "$($q.id) $([Convert]::ToBase64String($stream.ToArray()))"
            } finally {
                $stream.Dispose()
            }
        }
    } | node (Join-Path $PSScriptRoot 'encode-audio.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Audio encoding failed.' }
} finally {
    $synth.Dispose()
}
