// Small DOM helpers, the toast and the one dialog element.
export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...children.filter((c) => c != null && c !== false));
  return n;
}

let timer;
export function toast(text, action) {
  const t = $("toast");
  t.replaceChildren(text);
  if (action) t.append(el("button", { type: "button", class: "btn", onclick: () => { t.hidden = true; action.run(); } }, action.label));
  t.hidden = false;
  clearTimeout(timer);
  if (!action) timer = setTimeout(() => { t.hidden = true; }, 3000);
}

// Opens the dialog and resolves with the value given to close(), or undefined when dismissed.
// `build(close)` returns the content; a second dialog waits until the first is closed.
let line = Promise.resolve();
export function dialog(title, build, cls = "") {
  const show = () => new Promise((resolve) => {
    const d = $("dialog");
    let value;
    const close = (v) => { value = v; d.close(); };
    d.className = cls;
    const heading = el("h2", { tabIndex: -1 }, title);
    d.replaceChildren(heading, ...[build(close)].flat().filter(Boolean));
    d.onclose = () => resolve(value);
    d.onclick = (e) => { if (e.target === d) d.close(); };
    d.showModal();
    heading.focus(); // not the first text field, which would open the keyboard on phones
    d.scrollTop = 0;
  });
  const result = line.then(show);
  line = result.catch(() => {});
  return result;
}

export const buttons = (...b) => el("div", { class: "buttons" }, ...b);
export const button = (label, onclick, cls = "") => el("button", { type: "button", class: "btn " + cls, onclick }, label);

export const confirm = (title, text, yes) => dialog(title, (close) => [
  el("p", {}, text),
  buttons(button("Cancel", () => close(false)), button(yes, () => close(true), "primary")),
]);

export function when(time) {
  const d = new Date(time);
  return time && d.getFullYear() > 2000 ? d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
}
