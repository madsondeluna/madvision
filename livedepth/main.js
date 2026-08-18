/* profundidade continua da webcam, renderizada em WebGL2:
   o modelo atualiza quando consegue, o shader interpola entre os dois ultimos
   mapas e desenha a 60 fps com o video em resolucao cheia */
"use strict";

import { DepthEngine } from "../shared/depth.js";
import { createHandTracker } from "../shared/tracking.js";
import { startCamera, grabFrame } from "../shared/camera.js";
import { tokenColor, onModeChange } from "../shared/mode.js";

const statusEl = document.getElementById("status");
const video = document.getElementById("cam");
const out = document.getElementById("out");
const stage = document.getElementById("stage");
const setStatus = (t) => { statusEl.innerHTML = t; };

const CAP_W = 322;          // largura do frame enviado ao modelo
const INFER = 252;          // lado da inferencia (multiplo de 14)

/* ---------- webgl ---------- */

const gl = out.getContext("webgl2", { antialias: false });

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uVideo, uDepthA, uDepthB;
uniform float uMix, uIntensity, uLevel, uHandSeen, uAspect;
uniform int uEffect;
uniform vec2 uHand;
uniform vec3 uSeq[7];
uniform vec3 uBg, uAccent;
in vec2 vUv;
out vec4 frag;

float depthAt(vec2 uv) {
  return mix(texture(uDepthA, uv).r, texture(uDepthB, uv).r, uMix);
}
vec3 ramp(float t) {
  float x = clamp(t, 0.0, 1.0) * 6.0;
  int a = int(floor(x));
  int b = min(a + 1, 6);
  return mix(uSeq[a], uSeq[b], fract(x));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  float d = depthAt(vUv);
  vec3 vid = texture(uVideo, vUv).rgb;
  vec3 col;

  if (uEffect == 0) {
    /* mapa: rampa sequencial, mao desloca o ponto medio, dithering contra banding */
    float mid = uHandSeen > 0.5 ? uHand.x : 0.5;
    float t = (d - mid) * uIntensity + 0.5;
    t += (hash(gl_FragCoord.xy) - 0.5) / 96.0;
    col = ramp(t);
    /* linhas de nivel sutis */
    float f = fract(t * 14.0);
    float line = smoothstep(0.0, 0.10, f) * smoothstep(1.0, 0.90, f);
    col *= 0.93 + 0.07 * line;
  } else if (uEffect == 1) {
    /* fatias topograficas com bordas suaves; a fatia sob o nivel acende */
    float bands = floor(4.0 + uIntensity * 8.0);
    float b = floor(d * bands);
    float f = fract(d * bands);
    float sel = floor(uLevel * bands);
    float edge = smoothstep(0.0, 0.12, f) * smoothstep(1.0, 0.88, f);
    col = ramp(b / max(bands - 1.0, 1.0)) * (0.72 + 0.28 * edge);
    if (b == sel) {
      col = mix(col, uAccent, 0.85);
      col += uAccent * 0.25 * (1.0 - edge);
    }
  } else if (uEffect == 2) {
    /* nevoa: o longe dissolve no fundo do modo, com leve granulacao */
    float f = 1.0 - exp(-(1.0 - d) * 3.0 * max(uIntensity, 0.05));
    f = clamp(f + (hash(gl_FragCoord.xy + 7.0) - 0.5) * 0.03, 0.0, 1.0);
    col = mix(vid, uBg, f);
  } else {
    /* reluz: normais do gradiente, luz pontual na mao com difusa e especular */
    vec2 tx = 1.0 / vec2(textureSize(uDepthA, 0));
    float g = 6.0 * uIntensity;
    float dx = depthAt(vUv + vec2(tx.x, 0.0)) - depthAt(vUv - vec2(tx.x, 0.0));
    float dy = depthAt(vUv + vec2(0.0, tx.y)) - depthAt(vUv - vec2(0.0, tx.y));
    vec3 n = normalize(vec3(-dx * g, -dy * g, 1.0));
    vec2 lp = uHandSeen > 0.5 ? uHand : vec2(0.72, 0.65);
    vec3 L = normalize(vec3((lp - vUv) * vec2(1.6, 1.0), 0.55));
    float dist = distance(vec2(vUv.x * uAspect, vUv.y), vec2(lp.x * uAspect, lp.y));
    float att = 0.35 + 1.1 * exp(-dist * 2.2);
    float dif = max(dot(n, L), 0.0);
    float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
    col = vid * (0.18 + 0.95 * dif * att) + vec3(spec) * 0.30 * att;
  }

  /* anel do cursor da mao */
  if (uHandSeen > 0.5) {
    float r = distance(vec2(vUv.x * uAspect, vUv.y), vec2(uHand.x * uAspect, uHand.y));
    float ring = smoothstep(0.014, 0.006, abs(r - 0.035));
    col = mix(col, uAccent, ring * 0.85);
  }
  frag = vec4(col, 1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
  throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const aPos = gl.getAttribLocation(prog, "aPos");
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

const U = {};
["uVideo", "uDepthA", "uDepthB", "uMix", "uIntensity", "uLevel", "uHandSeen",
 "uAspect", "uEffect", "uHand", "uSeq", "uBg", "uAccent"].forEach(
  (n) => { U[n] = gl.getUniformLocation(prog, n); });
gl.uniform1i(U.uVideo, 0);
gl.uniform1i(U.uDepthA, 1);
gl.uniform1i(U.uDepthB, 2);

function makeTex(filter) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const videoTex = makeTex(gl.LINEAR);
let depthTexA = makeTex(gl.LINEAR);
let depthTexB = makeTex(gl.LINEAR);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

/* espelho da camera: o video e desenhado num canvas espelhado antes de subir */
const mirror = document.createElement("canvas");
const mirrorCtx = mirror.getContext("2d");

function uploadVideo() {
  if (!video.videoWidth) return;
  if (mirror.width !== video.videoWidth) {
    mirror.width = video.videoWidth;
    mirror.height = video.videoHeight;
  }
  mirrorCtx.save();
  mirrorCtx.translate(mirror.width, 0);
  mirrorCtx.scale(-1, 1);
  mirrorCtx.drawImage(video, 0, 0);
  mirrorCtx.restore();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, videoTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, mirror);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
}

function uploadDepth(tex, depth) {
  /* inverte linhas para v=0 ficar embaixo, como no video */
  const { data, width, height } = depth;
  const flipped = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    flipped.set(data.subarray(y * width, (y + 1) * width), (height - 1 - y) * width);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, flipped);
}

/* ---------- paleta dos tokens ---------- */

function rgbOf(tok) {
  return tokenColor(tok).match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => v / 255);
}
function pushPalette() {
  const seq = [];
  for (let i = 1; i <= 7; i++) seq.push(...rgbOf(`--seq-${i}`));
  gl.uniform3fv(U.uSeq, new Float32Array(seq));
  gl.uniform3fv(U.uBg, new Float32Array(rgbOf("--bg")));
  gl.uniform3fv(U.uAccent, new Float32Array(rgbOf("--accent")));
}
onModeChange(pushPalette);
pushPalette();

/* ---------- controles ---------- */

const EFFECTS = { depth: 0, slices: 1, fog: 2, relight: 3 };
let effect = 0;
document.querySelectorAll(".effect").forEach((btn) =>
  btn.addEventListener("click", () => {
    effect = EFFECTS[btn.dataset.effect];
    document.querySelectorAll(".effect").forEach((b) =>
      b.setAttribute("aria-pressed", String(b === btn)));
  }));

let intensity = 1;
const intEl = document.getElementById("intensity");
intEl.addEventListener("input", () => {
  intensity = intEl.value / 100;
  document.getElementById("intensity-v").textContent = intensity.toFixed(2);
});

const hand = { x: 0.5, y: 0.5, level: 0.5, seen: false };

/* ---------- laco do modelo ---------- */

const engine = new DepthEngine();
const capCanvas = document.createElement("canvas");
let mixT0 = 0, mixDur = 400, modelFps = 0, haveDepth = false;

async function modelLoop() {
  const t0 = performance.now();
  grabFrame(video, capCanvas, CAP_W);
  try {
    const d = await engine.estimate(capCanvas);
    [depthTexA, depthTexB] = [depthTexB, depthTexA];
    uploadDepth(depthTexB, d);
    const dt = performance.now() - t0;
    mixDur = Math.min(dt, 500);
    mixT0 = performance.now();
    modelFps = 1000 / dt;
    haveDepth = true;
  } catch (e) {
    setStatus("Depth failed: " + e.message);
  }
  setTimeout(modelLoop, 0);
}

/* ---------- render 60 fps ---------- */

function resize() {
  const w = stage.clientWidth;
  const h = Math.round(w * (video.videoHeight || 3) / (video.videoWidth || 4));
  const dpr = Math.min(devicePixelRatio, 2);
  if (out.width !== Math.round(w * dpr)) {
    out.width = Math.round(w * dpr);
    out.height = Math.round(h * dpr);
    out.style.height = "auto";
  }
}
addEventListener("resize", resize);

function render() {
  requestAnimationFrame(render);
  if (!haveDepth) return;
  resize();
  uploadVideo();
  gl.viewport(0, 0, out.width, out.height);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, depthTexA);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, depthTexB);
  gl.uniform1f(U.uMix, Math.min(1, (performance.now() - mixT0) / mixDur));
  gl.uniform1f(U.uIntensity, intensity);
  gl.uniform1f(U.uLevel, hand.level);
  gl.uniform1f(U.uHandSeen, hand.seen ? 1 : 0);
  gl.uniform1f(U.uAspect, out.width / out.height);
  gl.uniform1i(U.uEffect, effect);
  gl.uniform2f(U.uHand, hand.x, 1 - hand.y);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
requestAnimationFrame(render);

/* ---------- maos ---------- */

let detectHands = null;
function handLoop(ts) {
  requestAnimationFrame(handLoop);
  if (!detectHands || !video.videoWidth) return;
  const hands = detectHands(video, ts);
  if (hands.length) {
    const hd = hands[0];
    hand.x += (hd.tip.x - hand.x) * 0.35;
    hand.y += (hd.tip.y - hand.y) * 0.35;
    if (hd.pinching) hand.level = 1 - hd.tip.y;
    hand.seen = true;
  } else {
    hand.seen = false;
  }
}
requestAnimationFrame(handLoop);

setInterval(() => {
  if (haveDepth)
    setStatus(`Depth model: <span class="num">${modelFps.toFixed(1)}</span> updates per second (${engine.device}), display at 60`);
}, 1000);

/* ---------- arranque ---------- */

(async () => {
  try {
    setStatus("Requesting camera");
    await startCamera(video);
  } catch (e) {
    setStatus("Camera unavailable: " + e.message);
    return;
  }
  resize();
  setStatus("Loading hand tracker");
  detectHands = await createHandTracker(1);
  await engine.init(setStatus);
  engine.setInferenceSize(INFER);
  modelLoop();
})();
