/* janela holografica: malha deslocada pelo mapa de profundidade,
   camera guiada pela posicao da cabeca */
"use strict";

import * as THREE from "three";
import { DepthEngine } from "../shared/depth.js";
import { createFaceTracker } from "../shared/tracking.js";
import { startCamera, grabFrame } from "../shared/camera.js";

const statusEl = document.getElementById("status");
const stage = document.getElementById("stage");
const video = document.getElementById("cam");
const setStatus = (t) => { statusEl.textContent = t; };

/* ---------- cena ---------- */

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 50);
const CAM_Z = 3.4;
camera.position.set(0, 0, CAM_Z);

const uniforms = {
  uMap:   { value: null },
  uDepth: { value: null },
  uScale: { value: 0.9 },
  uTexel: { value: new THREE.Vector2(1 / 448, 1 / 448) },
};

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader: `
    uniform sampler2D uDepth;
    uniform float uScale;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 p = position;
      float d = texture2D(uDepth, uv).r;
      p.z += (d - 0.5) * uScale;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D uMap, uDepth;
    uniform vec2 uTexel;
    uniform float uScale;
    varying vec2 vUv;
    void main() {
      /* sombra do relevo: normal do gradiente de profundidade, luz fixa alta */
      float dx = texture2D(uDepth, vUv + vec2(uTexel.x, 0.)).r - texture2D(uDepth, vUv - vec2(uTexel.x, 0.)).r;
      float dy = texture2D(uDepth, vUv + vec2(0., uTexel.y)).r - texture2D(uDepth, vUv - vec2(0., uTexel.y)).r;
      vec3 n = normalize(vec3(-dx * uScale * 2.0, -dy * uScale * 2.0, 0.4));
      float shade = 0.78 + 0.30 * max(dot(n, normalize(vec3(0.25, 0.4, 0.85))), 0.0);
      gl_FragColor = vec4(texture2D(uMap, vUv).rgb * shade, 1.0);
    }`,
});

let mesh = null;

function resize() {
  const w = stage.clientWidth;
  const h = Math.round(w * 9 / 16);
  renderer.setSize(w, h, false);
  renderer.domElement.style.height = "auto";
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

/* profundidade vem com origem no topo; a malha usa v=0 embaixo, entao inverte linhas */
function depthTexture(depth) {
  const { data, width, height } = depth;
  const flipped = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    flipped.set(data.subarray(y * width, (y + 1) * width), (height - 1 - y) * width);
  const tex = new THREE.DataTexture(flipped, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function showScene(imageCanvas, depth) {
  const aspect = imageCanvas.width / imageCanvas.height;
  const w = 4, h = w / aspect;
  if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
  const geo = new THREE.PlaneGeometry(w, h, 220, Math.round(220 / aspect));
  mesh = new THREE.Mesh(geo, material);
  scene.add(mesh);

  uniforms.uMap.value?.dispose();
  uniforms.uDepth.value?.dispose();
  const tex = new THREE.CanvasTexture(imageCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  uniforms.uMap.value = tex;
  uniforms.uDepth.value = depthTexture(depth);
  uniforms.uTexel.value.set(1 / depth.width, 1 / depth.height);
}

/* ---------- captura e estimativa ---------- */

const engine = new DepthEngine();
const capCanvas = document.createElement("canvas");
let busy = false;

async function estimateAndShow(canvas) {
  if (busy || !engine.pipe) return;
  busy = true;
  setStatus("Estimating depth");
  try {
    const depth = await engine.estimate(canvas);
    showScene(canvas, depth);
    setStatus(`Depth ready (${engine.device}). Move your head to look around.`);
  } catch (e) {
    setStatus("Depth estimation failed: " + e.message);
  }
  busy = false;
}

document.getElementById("btn-capture").addEventListener("click", () => {
  grabFrame(video, capCanvas, 448);
  estimateAndShow(capCanvas);
});

const fileInput = document.getElementById("file");
document.getElementById("btn-upload").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const f = fileInput.files[0];
  if (!f) return;
  const img = new Image();
  img.onload = () => {
    const w = 448, h = Math.round((img.height / img.width) * w);
    capCanvas.width = w; capCanvas.height = h;
    capCanvas.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(img.src);
    estimateAndShow(capCanvas);
  };
  img.src = URL.createObjectURL(f);
});

/* ---------- sliders ---------- */

const relief = document.getElementById("relief");
const reliefV = document.getElementById("relief-v");
relief.addEventListener("input", () => {
  uniforms.uScale.value = relief.value / 100;
  reliefV.textContent = (relief.value / 100).toFixed(2);
});

const parallax = document.getElementById("parallax");
const parallaxV = document.getElementById("parallax-v");
let strength = 1;
parallax.addEventListener("input", () => {
  strength = parallax.value / 100;
  parallaxV.textContent = strength.toFixed(2);
});

/* ---------- cabeca -> camera ---------- */

let detectFace = null;
const target = { x: 0, y: 0, z: CAM_Z };
let lastFaceAt = 0;

function loop(ts) {
  requestAnimationFrame(loop);
  if (detectFace && video.videoWidth) {
    const f = detectFace(video, ts);
    if (f) {
      lastFaceAt = ts;
      target.x = (f.x - 0.5) * 2.6 * strength;
      target.y = (0.5 - f.y) * 1.8 * strength;
      const z = CAM_Z * (0.09 / Math.max(f.eyeDist, 0.03));
      target.z = THREE.MathUtils.clamp(z, 2.0, 5.0);
    }
  }
  if (ts - lastFaceAt > 1500) {
    /* sem face: deriva lenta para a cena nao morrer parada */
    target.x = Math.sin(ts / 2400) * 0.5 * strength;
    target.y = Math.cos(ts / 3100) * 0.3 * strength;
    target.z = CAM_Z;
  }
  camera.position.x += (target.x - camera.position.x) * 0.08;
  camera.position.y += (target.y - camera.position.y) * 0.08;
  camera.position.z += (target.z - camera.position.z) * 0.05;
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

/* ---------- arranque ---------- */

(async () => {
  try {
    setStatus("Requesting camera");
    await startCamera(video);
  } catch (e) {
    setStatus("Camera unavailable: " + e.message);
    return;
  }
  setStatus("Loading face tracker");
  detectFace = await createFaceTracker();
  await engine.init(setStatus);
  grabFrame(video, capCanvas, 448);
  estimateAndShow(capCanvas);
})();
