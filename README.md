# madvision

Interactive depth experiments in the browser. Monocular depth estimation runs client-side; camera, hands and face drive the interaction.

## Experiences

| Page | Input | What it does |
|---|---|---|
| `parallax/` | Face | Depth-displaced mesh of a captured or uploaded image; head position drives the camera for a window-parallax effect |
| `sculpt/` | Both hands | Point cloud from a webcam frame; a finger pushes points, a pinch pulls, paint mode tints with the categorical palette |
| `livedepth/` | One hand | Continuous depth of the webcam feed with four effects: depth map, slices, fog, relight; hand position steers, pinch scrubs |

## Stack

| Component | Source | Runtime |
|---|---|---|
| Depth estimation | `onnx-community/depth-anything-v2-small` via transformers.js 3 | WebGPU (fp16), WASM q8 fallback |
| Face landmarks | MediaPipe Tasks Vision `face_landmarker` | GPU delegate |
| Hand landmarks | MediaPipe Tasks Vision `hand_landmarker` | GPU delegate |
| 3D rendering | three.js 0.169 | WebGL 2 |
| Design system | Pure Design (`pure/tokens.css`, `pure/patterns.css`) | CSS |

All dependencies load from CDN; there is no build step.

## Run

```
python3 -m http.server 8080
```

Open `http://localhost:8080`. A secure context (localhost or HTTPS) is required for camera access. First visit downloads the depth model, about 50 MB, cached by the browser afterwards.

## Requirements

| Requirement | Value |
|---|---|
| Browser | Chrome or Edge with WebGPU; WASM fallback runs elsewhere at lower frame rates |
| Camera | Front-facing webcam, 640x480 or better |
| Network | Needed on every visit for CDN modules and tracking models |
