/* estimativa de profundidade no navegador: Depth Anything V2 small via transformers.js.
   WebGPU quando disponivel, senao WASM quantizado. Primeira carga baixa o modelo (~50 MB). */
"use strict";

import { pipeline, RawImage } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/dist/transformers.min.js";

const MODEL = "onnx-community/depth-anything-v2-small";

export class DepthEngine {
  constructor() {
    this.pipe = null;
    this.device = null;
  }

  async init(onStatus = () => {}) {
    const progress = (p) => {
      if (p.status === "progress" && p.file && p.file.endsWith(".onnx")) {
        onStatus(`Downloading model ${Math.round(p.progress || 0)}%`);
      }
    };
    const hasWebGPU = !!navigator.gpu;
    try {
      if (!hasWebGPU) throw new Error("no webgpu");
      onStatus("Loading depth model (WebGPU)");
      this.pipe = await pipeline("depth-estimation", MODEL, {
        device: "webgpu", dtype: "fp16", progress_callback: progress,
      });
      this.device = "webgpu";
    } catch (e) {
      onStatus("Loading depth model (WASM fallback)");
      this.pipe = await pipeline("depth-estimation", MODEL, {
        device: "wasm", dtype: "q8", progress_callback: progress,
      });
      this.device = "wasm";
    }
    onStatus(`Depth model ready (${this.device})`);
  }

  /* reduz o lado da inferencia (padrao 518); multiplo de 14, menor = mais fps */
  setInferenceSize(px) {
    const proc = this.pipe && this.pipe.processor;
    const ip = proc && (proc.image_processor || proc.feature_extractor || proc);
    if (ip && ip.size) ip.size = { width: px, height: px };
  }

  /* canvas -> RawImage de profundidade (Uint8, 0 longe .. 255 perto), no tamanho do canvas */
  async estimate(canvas) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const raw = new RawImage(im.data, canvas.width, canvas.height, 4);
    const { depth } = await this.pipe(raw);
    return depth; // { data, width, height, channels: 1 }
  }
}
