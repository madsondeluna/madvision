/* rastreio de face e maos: MediaPipe Tasks Vision, delegate GPU.
   Coordenadas devolvidas ja espelhadas (x = 1 - x bruto), coerentes com o preview em espelho. */
"use strict";

import {
  FilesetResolver,
  FaceLandmarker,
  HandLandmarker,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10/vision_bundle.mjs";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10/wasm";
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let fileset = null;
async function getFileset() {
  if (!fileset) fileset = await FilesetResolver.forVisionTasks(WASM);
  return fileset;
}

export async function createFaceTracker() {
  const fs = await getFileset();
  const lm = await FaceLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: FACE_MODEL, delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 1,
  });
  let lastTs = -1;
  /* devolve { x, y, eyeDist } com nariz espelhado, ou null */
  return function detect(video, ts) {
    if (ts <= lastTs) return null;
    lastTs = ts;
    const res = lm.detectForVideo(video, ts);
    const f = res.faceLandmarks && res.faceLandmarks[0];
    if (!f) return null;
    const nose = f[1];
    const dx = f[133].x - f[362].x, dy = f[133].y - f[362].y;
    return { x: 1 - nose.x, y: nose.y, eyeDist: Math.hypot(dx, dy) };
  };
}

export async function createHandTracker(numHands = 2) {
  const fs = await getFileset();
  const lm = await HandLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: HAND_MODEL, delegate: "GPU" },
    runningMode: "VIDEO",
    numHands,
  });
  let lastTs = -1;
  /* devolve lista de maos: { tip, thumb, pinch, pinching } em coords 0..1 espelhadas */
  return function detect(video, ts) {
    if (ts <= lastTs) return [];
    lastTs = ts;
    const res = lm.detectForVideo(video, ts);
    const hands = [];
    for (const h of res.landmarks || []) {
      const tip = { x: 1 - h[8].x, y: h[8].y };
      const thumb = { x: 1 - h[4].x, y: h[4].y };
      const pinch = Math.hypot(tip.x - thumb.x, tip.y - thumb.y);
      hands.push({ tip, thumb, pinch, pinching: pinch < 0.06 });
    }
    return hands;
  };
}
