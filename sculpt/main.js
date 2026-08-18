/* nuvem de pontos da webcam, esculpida com os dedos:
   dedo aberto empurra, pinca puxa, modo paint tinge com a paleta categorica */
"use strict";

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DepthEngine } from "../shared/depth.js";
import { createHandTracker } from "../shared/tracking.js";
import { startCamera, grabFrame } from "../shared/camera.js";
import { tokenColor, onModeChange } from "../shared/mode.js";

const statusEl = document.getElementById("status");
const stage = document.getElementById("stage");
const video = document.getElementById("cam");
const setStatus = (t) => { statusEl.textContent = t; };

/* ---------- cena ---------- */

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 50);
camera.position.set(0, 0, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;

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

/* ---------- nuvem ---------- */

const RELIEF = 1.4;
const WORLD_W = 4;
let n = 0, cols = 0, rows = 0, worldH = 0;
let base, pos, vel, color0;
let points = null, geo = null;

function buildCloud(imageCanvas, depth) {
  const step = 2;
  cols = Math.floor(depth.width / step);
  rows = Math.floor(depth.height / step);
  n = cols * rows;
  worldH = WORLD_W * (depth.height / depth.width);

  base = new Float32Array(n * 3);
  pos = new Float32Array(n * 3);
  vel = new Float32Array(n * 3);
  color0 = new Float32Array(n * 3);

  const ctx = imageCanvas.getContext("2d", { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, imageCanvas.width, imageCanvas.height).data;

  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      const px = c * step, py = r * step;
      const d = depth.data[py * depth.width + px] / 255;
      const u = px / depth.width, v = py / depth.height;
      base[i * 3]     = (u - 0.5) * WORLD_W;
      base[i * 3 + 1] = (0.5 - v) * worldH;
      base[i * 3 + 2] = (d - 0.5) * RELIEF;
      const k = (py * imageCanvas.width + px) * 4;
      color0[i * 3]     = img[k] / 255;
      color0[i * 3 + 1] = img[k + 1] / 255;
      color0[i * 3 + 2] = img[k + 2] / 255;
    }
  }
  pos.set(base);

  if (points) { scene.remove(points); geo.dispose(); points.material.dispose(); }
  geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(color0.slice(), 3));
  const mat = new THREE.PointsMaterial({ size: 0.03, vertexColors: true });
  points = new THREE.Points(geo, mat);
  scene.add(points);
}

/* ---------- cursores dos dedos ---------- */

const cursors = [0, 1].map(() => {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 16, 16),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9 })
  );
  m.visible = false;
  scene.add(m);
  return m;
});

function refreshCursorColor() {
  const rgb = tokenColor("--accent").match(/\d+(\.\d+)?/g).map(Number);
  cursors.forEach((c) => c.material.color.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255));
}
onModeChange(refreshCursorColor);
refreshCursorColor();

/* ---------- controles ---------- */

const CHART_TOKENS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", "--chart-6", "--chart-7", "--chart-8"];
let chartIdx = 0;
let paintRGB = [1, 1, 1];
const swatch = document.getElementById("swatch");

function setPaintColor() {
  const tok = CHART_TOKENS[chartIdx];
  const rgb = tokenColor(tok).match(/\d+(\.\d+)?/g).map(Number);
  paintRGB = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
  swatch.style.background = `var(${tok})`;
}
document.getElementById("btn-color").addEventListener("click", () => {
  chartIdx = (chartIdx + 1) % CHART_TOKENS.length;
  setPaintColor();
});
onModeChange(setPaintColor);
setPaintColor();

const paintBtn = document.getElementById("btn-paint");
let painting = false;
paintBtn.addEventListener("click", () => {
  painting = !painting;
  paintBtn.setAttribute("aria-pressed", String(painting));
});

let radius = 0.4, force = 1;
const radiusEl = document.getElementById("radius");
radiusEl.addEventListener("input", () => {
  radius = radiusEl.value / 100;
  document.getElementById("radius-v").textContent = radius.toFixed(2);
});
const forceEl = document.getElementById("force");
forceEl.addEventListener("input", () => {
  force = forceEl.value / 100;
  document.getElementById("force-v").textContent = force.toFixed(2);
});

document.getElementById("btn-reset").addEventListener("click", () => {
  if (!points) return;
  pos.set(base);
  vel.fill(0);
  geo.attributes.color.array.set(color0);
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
});

/* ---------- captura ---------- */

const engine = new DepthEngine();
const capCanvas = document.createElement("canvas");
let busy = false;

async function capture() {
  if (busy || !engine.pipe) return;
  busy = true;
  setStatus("Estimating depth");
  grabFrame(video, capCanvas, 448);
  try {
    const depth = await engine.estimate(capCanvas);
    buildCloud(capCanvas, depth);
    setStatus(`Cloud ready: ${n.toLocaleString("en-US")} points. Push with a finger, pinch to pull.`);
  } catch (e) {
    setStatus("Depth estimation failed: " + e.message);
  }
  busy = false;
}
document.getElementById("btn-capture").addEventListener("click", capture);

/* ---------- fisica + maos ---------- */

let detectHands = null;
const FINGER_Z = 0.55;

function loop(ts) {
  requestAnimationFrame(loop);
  controls.update();

  const hands = detectHands && video.videoWidth ? detectHands(video, ts) : [];
  const active = [];
  hands.slice(0, 2).forEach((h, idx) => {
    const fx = (h.tip.x - 0.5) * WORLD_W;
    const fy = (0.5 - h.tip.y) * worldH;
    active.push({ x: fx, y: fy, z: FINGER_Z, pull: h.pinching });
    const cur = cursors[idx];
    cur.visible = true;
    cur.position.set(fx, fy, FINGER_Z);
    cur.scale.setScalar(h.pinching ? 0.6 : 1);
  });
  for (let i = hands.length; i < 2; i++) cursors[i].visible = false;

  if (points && n) {
    const colArr = geo.attributes.color.array;
    const r2 = radius * radius;
    for (let i = 0; i < n; i++) {
      const ix = i * 3, iy = ix + 1, iz = ix + 2;
      /* mola de volta a forma base */
      vel[ix] += (base[ix] - pos[ix]) * 0.02;
      vel[iy] += (base[iy] - pos[iy]) * 0.02;
      vel[iz] += (base[iz] - pos[iz]) * 0.02;
      for (const f of active) {
        const dx = pos[ix] - f.x, dy = pos[iy] - f.y, dz = pos[iz] - f.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r2) {
          const d = Math.sqrt(d2) || 1e-4;
          const fall = (1 - d / radius);
          if (painting) {
            colArr[ix] += (paintRGB[0] - colArr[ix]) * fall * 0.3;
            colArr[iy] += (paintRGB[1] - colArr[iy]) * fall * 0.3;
            colArr[iz] += (paintRGB[2] - colArr[iz]) * fall * 0.3;
            geo.attributes.color.needsUpdate = true;
          } else {
            const s = (f.pull ? -1 : 1) * fall * 0.02 * force / d;
            vel[ix] += dx * s;
            vel[iy] += dy * s;
            vel[iz] += dz * s;
          }
        }
      }
      vel[ix] *= 0.88; vel[iy] *= 0.88; vel[iz] *= 0.88;
      pos[ix] += vel[ix]; pos[iy] += vel[iy]; pos[iz] += vel[iz];
    }
    geo.attributes.position.needsUpdate = true;
  }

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
  setStatus("Loading hand tracker");
  detectHands = await createHandTracker(2);
  await engine.init(setStatus);
  capture();
})();
