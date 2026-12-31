# Human face-engine model files

The engine uses the pinned `@vladmandic/human` 3.3.6 IIFE and loads all model weights from this directory. Download the files below into the exact paths shown; the `.json` and `.bin` files for each model must remain together.

From PowerShell in the `frontend` directory, download all 13 required model and WASM files with:

```powershell
powershell -ExecutionPolicy Bypass -File .\download-human-models.ps1
```

The script writes files beside this README and under `wasm/`. The browser loads these local files when face enrollment starts. It still loads the pinned Human JavaScript library from jsDelivr.

## Face models

Put these ten files directly in `frontend/models/human/`:

- `blazeface.json`
- `blazeface.bin`
- `facemesh.json`
- `facemesh.bin`
- `faceres.json`
- `faceres.bin`
- `antispoof.json`
- `antispoof.bin`
- `liveness.json`
- `liveness.bin`

The URLs are the exact versioned npm package files. From the project root, PowerShell can download them with:

```powershell
$modelRoot = Join-Path (Get-Location) "frontend/models/human"
New-Item -ItemType Directory -Force -Path $modelRoot | Out-Null
$modelFiles = @(
    "blazeface.json", "blazeface.bin",
    "facemesh.json", "facemesh.bin",
    "faceres.json", "faceres.bin",
    "antispoof.json", "antispoof.bin",
    "liveness.json", "liveness.bin"
)
foreach ($file in $modelFiles) {
    $url = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/$file"
    Invoke-WebRequest -Uri $url -OutFile (Join-Path $modelRoot $file)
}
```

## WASM fallback files

Put these three files under `frontend/models/human/wasm/`:

- `tfjs-backend-wasm.wasm`
- `tfjs-backend-wasm-simd.wasm`
- `tfjs-backend-wasm-threaded-simd.wasm`

They come from the pinned TensorFlow.js WASM backend package version 4.22.0:

```powershell
$wasmRoot = Join-Path (Get-Location) "frontend/models/human/wasm"
New-Item -ItemType Directory -Force -Path $wasmRoot | Out-Null
$wasmFiles = @(
    "tfjs-backend-wasm.wasm",
    "tfjs-backend-wasm-simd.wasm",
    "tfjs-backend-wasm-threaded-simd.wasm"
)
foreach ($file in $wasmFiles) {
    $url = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/wasm-out/$file"
    Invoke-WebRequest -Uri $url -OutFile (Join-Path $wasmRoot $file)
}
```

Keep these assets with the frontend when hosting it. Model and WASM requests use same-origin local paths after download. The Human JavaScript IIFE itself is loaded from the pinned jsDelivr URL by `faceEngine.js`, so the first library load still needs CDN access; for a fully disconnected first launch, the same 3.3.6 IIFE must also be hosted locally.
