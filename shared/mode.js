/* modo de cor: o estado mora no endereco, links .keep-mode propagam */
"use strict";

const MODES = ["", "paper-like", "deep-blue", "dark"];
const themeMeta = document.querySelector('meta[name="theme-color"]');

const probe = document.createElement("div");
probe.style.cssText = "position:absolute;visibility:hidden";
document.body.appendChild(probe);

function resolve(name) {
  probe.style.color = "var(" + name + ")";
  const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g);
  return "#" + m.slice(0, 3).map((c) => (+c).toString(16).padStart(2, "0")).join("");
}

function applyMode(mode, record) {
  document.documentElement.className = mode;
  document.querySelectorAll(".mode-btn").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  themeMeta.setAttribute("content", resolve("--bg"));
  document.querySelectorAll("a.keep-mode").forEach((a) => {
    const url = new URL(a.getAttribute("href"), location.href);
    if (mode) url.searchParams.set("mode", mode);
    else url.searchParams.delete("mode");
    a.setAttribute("href", url.pathname + url.search);
  });
  if (!record) return;
  const url = new URL(location.href);
  if (mode) url.searchParams.set("mode", mode);
  else url.searchParams.delete("mode");
  history.replaceState(null, "", url);
}

document.querySelectorAll(".mode-btn").forEach((btn) =>
  btn.addEventListener("click", () => applyMode(btn.dataset.mode, true)));

const asked = new URL(location.href).searchParams.get("mode") || "";
applyMode(MODES.includes(asked) ? asked : "", false);

/* le um token computado como cor rgb; util para desenhar em canvas */
export function tokenColor(name) {
  probe.style.color = "var(" + name + ")";
  return getComputedStyle(probe).color;
}

export function onModeChange(cb) {
  document.querySelectorAll(".mode-btn").forEach((btn) =>
    btn.addEventListener("click", () => cb()));
}
