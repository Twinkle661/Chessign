// A colour picker: hue on a ring, saturation and brightness on the square inside it.
import { fromHsv, toHsv } from "./color.js";
import { el } from "./dom.js";

const clamp = (v) => Math.min(1, Math.max(0, v));

// oninput runs while the colour changes, onchange once it is settled. set(hex) moves the handles without calling either.
export function picker(hex, oninput, onchange) {
  let c = toHsv(hex);
  const hueDot = el("i"), toneDot = el("i");
  const ring = el("div", { class: "hue", tabIndex: 0, role: "slider", "aria-label": "Hue", "aria-valuemin": 0, "aria-valuemax": 359 }, hueDot);
  const square = el("div", { class: "tone", tabIndex: 0, role: "slider", "aria-label": "Saturation and brightness, use all four arrow keys", "aria-valuemin": 0, "aria-valuemax": 100 }, toneDot);

  const draw = () => {
    const a = (c.h - 90) * Math.PI / 180;
    hueDot.style.left = 50 + 44.5 * Math.cos(a) + "%";
    hueDot.style.top = 50 + 44.5 * Math.sin(a) + "%";
    hueDot.style.background = square.style.backgroundColor = fromHsv({ h: c.h, s: 1, v: 1 });
    toneDot.style.left = c.s * 100 + "%";
    toneDot.style.top = (1 - c.v) * 100 + "%";
    toneDot.style.background = fromHsv(c);
    ring.setAttribute("aria-valuenow", Math.round(c.h) % 360);
    square.setAttribute("aria-valuenow", Math.round(c.v * 100));
    square.setAttribute("aria-valuetext", `Saturation ${Math.round(c.s * 100)}%, brightness ${Math.round(c.v * 100)}%`);
  };
  const change = (part) => { c = { ...c, ...part }; draw(); oninput(fromHsv(c)); };

  const drag = (node, move) => {
    node.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      e.preventDefault();
      node.focus({ preventScroll: true });
      node.setPointerCapture(e.pointerId);
      move(e);
      node.onpointermove = move;
      node.onpointerup = node.onpointercancel = () => { node.onpointermove = node.onpointerup = node.onpointercancel = null; onchange(fromHsv(c)); };
    });
  };
  drag(ring, (e) => {
    const r = ring.getBoundingClientRect();
    change({ h: (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI + 450) % 360 });
  });
  drag(square, (e) => {
    const r = square.getBoundingClientRect();
    change({ s: clamp((e.clientX - r.left) / r.width), v: clamp(1 - (e.clientY - r.top) / r.height) });
  });

  const keys = (node, steps) => {
    node.addEventListener("keydown", (e) => {
      const step = steps[e.key]?.(e.shiftKey ? 10 : 1);
      if (!step) return;
      e.preventDefault();
      e.stopPropagation(); // the arrow keys also browse the game
      change(step);
    });
    node.addEventListener("keyup", (e) => { if (steps[e.key]) onchange(fromHsv(c)); });
  };
  const turn = (n) => ({ h: (c.h + n + 360) % 360 });
  keys(ring, { ArrowRight: turn, ArrowUp: turn, ArrowLeft: (n) => turn(-n), ArrowDown: (n) => turn(-n) });
  keys(square, {
    ArrowRight: (n) => ({ s: clamp(c.s + n / 100) }), ArrowLeft: (n) => ({ s: clamp(c.s - n / 100) }),
    ArrowUp: (n) => ({ v: clamp(c.v + n / 100) }), ArrowDown: (n) => ({ v: clamp(c.v - n / 100) }),
  });

  draw();
  return {
    node: el("div", { class: "wheel" }, ring, square),
    set(next) {
      const n = toHsv(next);
      c = n.s && n.v ? n : { ...n, h: c.h }; // greys have no hue of their own; keep the last one
      draw();
    },
  };
}
