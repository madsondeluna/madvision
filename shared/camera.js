/* webcam frontal; devolve o <video> ja tocando */
"use strict";

export async function startCamera(videoEl, width = 640, height = 480) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: width }, height: { ideal: height }, facingMode: "user" },
    audio: false,
  });
  videoEl.srcObject = stream;
  await videoEl.play();
  await new Promise((res) => {
    if (videoEl.videoWidth) res();
    else videoEl.addEventListener("loadeddata", res, { once: true });
  });
  return videoEl;
}

/* desenha o frame atual espelhado (como num espelho) num canvas na largura pedida */
export function grabFrame(videoEl, canvas, targetWidth = 448) {
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  const w = targetWidth;
  const h = Math.round((vh / vw) * w);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, w, h);
  ctx.restore();
  return canvas;
}
