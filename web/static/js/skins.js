// Applies a skin (stylesheet and pieces) and one of its palettes (CSS variables), or a palette worked out from the player's own colour.
import { derive } from "./color.js";
import { setting } from "./local.js";

const dark = matchMedia("(prefers-color-scheme: dark)");
const kebab = (s) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
let glyphs = {}, list = [], active, onApply = () => {};
let own = {}; // the player's colours, by colorKey

export const skins = () => list;
export const current = () => active; // { skin, palette, auto, custom }; custom is "", "custom", "custom-light" or "custom-dark"
export const colorKey = () => `${active.skin.name}.${active.palette.scheme}`;
export const color = (skin = active.skin, scheme = active.palette.scheme) => own[`${skin.name}.${scheme}`] || standard(skin, scheme);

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

// The player's colours changed, here or on another device.
export function setColors(colors) {
  own = colors || {};
  if (active?.custom) return apply();
}

// Shows a colour without keeping it.
export const preview = (hex) => paint(customPalette(active.skin, active.palette.scheme, hex));

function standard(skin, scheme) {
  const { from, seed } = skin.custom[scheme];
  return skin.palettes.find((p) => p.name === from).colors[seed];
}

function customPalette(skin, scheme, hex) {
  const { from, colors } = skin.custom[scheme];
  return { name: "custom", label: "Custom", scheme, colors: derive(skin.palettes.find((p) => p.name === from).colors, colors, hex) };
}

async function apply() {
  const skin = list.find((s) => s.name === setting("skin")) || list[0];
  if (!skin) return;
  const name = setting("palette") || "", system = dark.matches ? "dark" : "light";
  const custom = skin.custom && /^custom(-light|-dark)?$/.test(name) ? name : "";
  const scheme = custom.split("-")[1] || system;
  const wanted = skin.palettes.find((p) => p.name === name);
  const palette = custom ? customPalette(skin, scheme, color(skin, scheme)) : wanted || skin.palettes.find((p) => p.name === skin.default[system]);
  const [shapes] = await Promise.all([
    skin.pieces === "shapes" ? fetch(`/skins/${skin.name}/pieces.json`).then((r) => r.json()).catch(() => null) : null,
    stylesheet(`/skins/${skin.name}/skin.css`),
  ]);
  paint(palette);
  document.documentElement.dataset.skin = skin.name;
  active = { skin, palette, custom, auto: !custom && !wanted, shapes };
  onApply();
}

function paint(palette) {
  const root = document.documentElement;
  root.removeAttribute("style");
  for (const [k, v] of Object.entries(palette.colors)) root.style.setProperty("--" + kebab(k), v);
  root.style.colorScheme = palette.scheme;
  root.dataset.scheme = palette.scheme;
  document.querySelector("meta[name=theme-color]").content = palette.colors.bg;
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
