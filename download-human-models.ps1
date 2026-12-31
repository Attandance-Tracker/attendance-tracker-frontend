$ErrorActionPreference = "Stop"

$modelRoot = Join-Path $PSScriptRoot "models\human"
$wasmRoot = Join-Path $modelRoot "wasm"
New-Item -ItemType Directory -Force -Path $modelRoot, $wasmRoot | Out-Null

$downloads = @(
    @{ Name = "blazeface.json"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/blazeface.json"; Directory = $modelRoot },
    @{ Name = "blazeface.bin"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/blazeface.bin"; Directory = $modelRoot },
    @{ Name = "facemesh.json"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/facemesh.json"; Directory = $modelRoot },
    @{ Name = "facemesh.bin"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/facemesh.bin"; Directory = $modelRoot },
    @{ Name = "faceres.json"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/faceres.json"; Directory = $modelRoot },
    @{ Name = "faceres.bin"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/faceres.bin"; Directory = $modelRoot },
    @{ Name = "antispoof.json"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/antispoof.json"; Directory = $modelRoot },
    @{ Name = "antispoof.bin"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/antispoof.bin"; Directory = $modelRoot },
    @{ Name = "liveness.json"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/liveness.json"; Directory = $modelRoot },
    @{ Name = "liveness.bin"; Url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/liveness.bin"; Directory = $modelRoot },
    @{ Name = "tfjs-backend-wasm.wasm"; Url = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/wasm-out/tfjs-backend-wasm.wasm"; Directory = $wasmRoot },
    @{ Name = "tfjs-backend-wasm-simd.wasm"; Url = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/wasm-out/tfjs-backend-wasm-simd.wasm"; Directory = $wasmRoot },
    @{ Name = "tfjs-backend-wasm-threaded-simd.wasm"; Url = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/wasm-out/tfjs-backend-wasm-threaded-simd.wasm"; Directory = $wasmRoot }
)

foreach ($download in $downloads) {
    $destination = Join-Path $download.Directory $download.Name
    $partial = "$destination.partial"
    try {
        Write-Host "Downloading $($download.Name)..."
        Invoke-WebRequest -Uri $download.Url -OutFile $partial -TimeoutSec 180
        $file = Get-Item -LiteralPath $partial
        if ($file.Length -lt 1024) {
            throw "Downloaded file is unexpectedly small ($($file.Length) bytes)."
        }
        Move-Item -LiteralPath $partial -Destination $destination -Force
    } catch {
        Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
        throw "Could not download $($download.Name) from $($download.Url). Check internet/CDN access. $($_.Exception.Message)"
    }
}

Write-Host "Downloaded all 13 Human model and WASM files under $modelRoot"
