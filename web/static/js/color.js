// Colour maths: hex, HSV for the picker, OKLCH for deriving a palette from one colour. No page access here.
const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");
const toHex = (rgb) => ("#" + rgb.map(hex2).join("")).toUpperCase();
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

// "#abc", "abc", "aabbcc" or "#AABBCC" to "#AABBCC"; anything else to null.
export function parseHex(text) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!m) return null;
  return "#" + (m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]).toUpperCase();
}

export function toHsv(hex) { // h in degrees, s and v from 0 to 1
  const [r, g, b] = toRgb(hex), v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v ? d / v : 0, v };
}

export function fromHsv({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return toHex([f(5), f(3), f(1)]);
}

function toOklch(hex) {
  const [r, g, b] = toRgb(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7821717593 * m - 0.8086757660 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

// Colours outside sRGB lose chroma until they fit; hue and lightness stay.
function fromOklch({ l, c, h }) {
  for (;; c *= 0.97) {
    const a = c * Math.cos(h), b = c * Math.sin(h);
    const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
    const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
    if (c < 0.002 || rgb.every((v) => v > -0.0005 && v < 1.0005)) return toHex(rgb.map((v) => gamma(Math.min(1, Math.max(0, v)))));
  }
}

const luminance = (hex) => { const [r, g, b] = toRgb(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function contrast(a, b) { // WCAG, 1 to 21
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export const mix = (top, under, alpha) => { const u = toRgb(under); return toHex(toRgb(top).map((v, i) => v * alpha + u[i] * (1 - alpha))); };

const READABLE = 4.5;
// The rules a skin can use under "custom" in skin.json; docs/SKINS.md explains them. `get` returns a colour decided earlier.
function rule(r, seed, get) {
  if (r.on) return contrast("#FFFFFF", get(r.on)) >= contrast("#000000", get(r.on)) ? "#FFFFFF" : "#000000";
  if (r.veil) {
    let alpha = r.alpha;
    while (alpha < 1 && contrast(get(r.text), mix(r.veil, get(r.over), alpha)) < READABLE) alpha += 0.02;
    return `rgb(${toRgb(r.veil).map((v) => Math.round(v * 255)).join(" ")} / ${Math.min(1, alpha).toFixed(2)})`;
  }
  if (r.plate) return contrast(get(r.text), get(r.over)) < READABLE ? get(r.plate) : "transparent";
  if (!r.l) return seed;
  const { l, c, h } = toOklch(seed);
  return fromOklch({ l: Math.min(r.l[1], Math.max(r.l[0], l)), c: c * (r.c ?? 1), h });
}

// All colours of a palette, with those in `rules` worked out from one chosen colour.
export function derive(base, rules, seed) {
  const colors = { ...base };
  for (const [name, r] of Object.entries(rules)) colors[name] = rule(r, seed, (n) => colors[n]);
  return colors;
}
