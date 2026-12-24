// Applies a skin (stylesheet and pieces) and one of its palettes (CSS variables).
import { setting } from "./local.js";

const dark = matchMedia("(prefers-color-scheme: dark)");
const kebab = (s) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
let glyphs = {}, list = [], active, onApply = () => {};

export const skins = () => list;
export const current = () => active; // { skin, palette, auto }

export async function init(callback) {
  onApply = callback;
  glyphs = await (await fetch("/js/pieces.json")).json();
  list = setting("skins") || [];
  if (list.length) await apply();
  const fresh = refresh();
  if (!list.length) await fresh;
  dark.addEventListener("change", apply);
}

async function refresh() {
  try {
    const res = await fetch("/api/skins", { redirect: "manual" });
    if (!res.ok) return;
    const next = await res.json();
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    list = next;
    setting("skins", list);
    await apply();
  } catch { /* offline: the stored list stays in use */ }
}

export function choose(skin, palette) { // palette "" follows the system
  setting("skin", skin);
  setting("palette", palette);
  return apply();
}

async function apply() {
  const skin = list.find((s) => s.name === setting("skin")) || list[0];
  if (!skin) return;
  const wanted = skin.palettes.find((p) => p.name === setting("palette"));
  const palette = wanted || skin.palettes.find((p) => p.name === (dark.matches ? skin.default.dark : skin.default.light));
  const [shapes] = await Promise.all([
    skin.pieces === "shapes" ? fetch(`/skins/${skin.name}/pieces.json`).then((r) => r.json()).catch(() => null) : null,
    stylesheet(`/skins/${skin.name}/skin.css`),
  ]);
  const root = document.documentElement;
  root.removeAttribute("style");
  for (const [k, v] of Object.entries(palette.colors)) root.style.setProperty("--" + kebab(k), v);
  root.style.colorScheme = palette.scheme;
  root.dataset.scheme = palette.scheme;
  root.dataset.skin = skin.name;
  document.querySelector("meta[name=theme-color]").content = palette.colors.bg;
  active = { skin, palette, auto: !wanted, shapes };
  onApply();
}

function stylesheet(href) {
  const old = document.getElementById("skin-css");
  if (old?.getAttribute("href") === href) return;
  return new Promise((resolve) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href, id: "skin-css" });
    link.onload = link.onerror = () => { old?.remove(); resolve(); };
    if (old) old.id = "";
    document.head.append(link);
  });
}

export function piece(type, color) {
  if (active?.skin.pieces === "images") {
    const img = document.createElement("img");
    img.src = `/skins/${active.skin.name}/pieces/${color}${type.toUpperCase()}.svg`;
    img.alt = "";
    img.draggable = false;
    img.className = "piece";
    return img;
  }
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg"), shape = (active?.shapes || glyphs)[type];
  svg.setAttribute("viewBox", shape.vb);
  svg.setAttribute("class", `piece ${color === "w" ? "white" : "black"}`);
  svg.setAttribute("aria-hidden", "true");
  for (const [d, cls] of [[shape.d, "body"], [shape.line, "line"]]) {
    if (!d) continue;
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", cls);
    svg.append(path);
  }
  return svg;
}
