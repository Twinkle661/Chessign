// What the dialogs look like. They return the user's choice; app.js acts on it.
import { miniBoard } from "./board.js";
import { button, buttons, dialog, el, when } from "./dom.js";
import { isOver, parseUci, replay, sanLine } from "./game.js";
import { deviceName, setting } from "./local.js";
import { SLOTS } from "./records.js";
import * as skins from "./skins.js";

const COLOR = { w: "White", b: "Black" };

export const describe = (g) => {
  if (!g) return "Empty";
  const n = Math.ceil(g.moves.length / 2);
  const who = g.opponent.type === "none" ? "Study board" : `${COLOR[g.side]} vs Stockfish level ${g.opponent.level}`;
  return `${who}, ${n} ${n === 1 ? "move" : "moves"}${isOver(g) ? ", " + g.result : ""}`;
};

// A row of radio buttons drawn as one control.
function choice(name, options, value, onchange) {
  return el("div", { class: "choice", role: "radiogroup" }, ...options.map(([v, label]) =>
    el("label", {}, el("input", { type: "radio", name, value: v, checked: v === value, onchange: () => onchange(v) }), el("span", {}, label))));
}

const field = (label, control) => el("div", { class: "field" }, el("span", { class: "label" }, label), control);

export function newGameDialog(records) {
  const { game, autosave, boundSlot } = records.current;
  const pick = { side: game.side, type: game.opponent.type, level: game.opponent.level, slot: autosave ? boundSlot : "" };
  return dialog("New game", (close) => {
    const level = el("input", { type: "range", min: 0, max: 20, value: pick.level, "aria-label": "Level", oninput: () => { pick.level = +level.value; update(); } });
    const levelField = field("", level), warning = el("p", { class: "warning" }), start = button("Start", () => close(pick), "primary");
    const update = () => {
      levelField.hidden = pick.type === "none";
      levelField.firstChild.textContent = "Level " + pick.level;
      const lost = [];
      if (game.moves.length && !isOver(game)) lost.push("The current game is not finished.");
      const there = pick.slot ? records.all[pick.slot].game : null;
      if (there?.moves.length) lost.push(`Slot ${pick.slot} will be overwritten (${describe(there)}).`);
      warning.textContent = lost.join(" ");
      warning.hidden = !lost.length;
      start.textContent = lost.length ? "Replace and start" : "Start";
    };
    update();
    return [
      field("Opponent", choice("type", [["stockfish", "Stockfish"], ["none", "None"]], pick.type, (v) => { pick.type = v; update(); })),
      levelField,
      field("You play", choice("side", [["w", "White"], ["b", "Black"]], pick.side, (v) => { pick.side = v; })),
      autosave && field("Autosave to", choice("slot", SLOTS.map((s) => [s, "Slot " + s]), pick.slot, (v) => { pick.slot = v; update(); })),
      warning,
      buttons(button("Cancel", () => close()), start),
    ];
  });
}

export function savesDialog(records) {
  const { autosave, boundSlot } = records.current;
  return dialog("Saves", (close) => [
    el("label", { class: "switch" }, el("span", {}, "Autosave"),
      el("input", { type: "checkbox", role: "switch", checked: autosave, onchange: (e) => close({ autosave: e.target.checked }) })),
    el("p", { class: "note" }, autosave ? `Every move is also saved to slot ${boundSlot}.` : "Slots change only when you press Save. The current game always syncs."),
    ...SLOTS.map((slot) => {
      const r = records.all[slot], load = button("Load", () => close({ load: slot }));
      load.disabled = !r.game;
      return el("div", { class: "slot" + (slot === boundSlot ? " bound" : "") },
        el("div", {}, el("b", {}, "Slot " + slot), el("span", {}, describe(r.game)), el("small", {}, [when(r.game && r.updatedAt), r.game && r.device].filter(Boolean).join(", "))),
        load, button("Save", () => close({ save: slot })));
    }),
    buttons(button("Close", () => close())),
  ]);
}

export function promotionDialog(color) {
  return dialog("Promote to", (close) => el("div", { class: "promotion" },
    ...[["q", "Queen"], ["r", "Rook"], ["b", "Bishop"], ["n", "Knight"]].map(([t, label]) =>
      el("button", { type: "button", class: "btn", "aria-label": label, onclick: () => close(t) }, skins.piece(t, color)))));
}

export function copyDialog(text) {
  const area = el("textarea", { readOnly: true, rows: 12, value: text });
  setTimeout(() => { area.focus(); area.select(); });
  return dialog("Copy this text", (close) => [
    el("p", { class: "note" }, "The browser did not allow copying. The text is selected, so you can copy it yourself."),
    area, buttons(button("Close", () => close())),
  ]);
}

export function conflictDialog(name, local) {
  const server = local.conflict, a = local.game, b = server.game;
  let shared = 0;
  if (a && b) while (shared < a.moves.length && a.moves[shared] === b.moves[shared]) shared++;
  const related = a && b && (a.id === b.id || shared > 0);

  const column = (title, rec, choose) => {
    const g = rec.game, last = g?.moves.length ? parseUci(g.moves.at(-1)) : null;
    const after = g && (related ? sanLine(g.moves.slice(0, shared), g.moves.slice(shared)) : sanLine([], g.moves));
    return el("div", { class: "version" },
      el("h3", {}, title),
      el("small", {}, [rec.device, when(rec.updatedAt)].filter(Boolean).join(", ")),
      g ? miniBoard(replay(g.moves), g.side, last && [last.from, last.to]) : el("p", {}, "Empty"),
      el("p", {}, describe(g)),
      g && el("p", { class: "after" }, after || "No further moves"),
      name === "current" && el("small", {}, rec.autosave ? `Autosave on, slot ${rec.boundSlot}` : "Autosave off"),
      button(choose, () => close(title === "This device"), "primary"));
  };
  let close;
  return dialog(name === "current" ? "The current game differs" : `Slot ${name} differs`, (c) => {
    close = c;
    return [
      el("p", {}, "It changed both here and on another device. Choose which one to keep. The other stays on this device as a backup."),
      related && el("p", { class: "note" }, shared ? `The same through ${sanLine(a.moves.slice(0, shared - 1), a.moves.slice(shared - 1, shared))}. After that:` : "They differ from the first move:"),
      el("div", { class: "versions" }, column("This device", local, "Keep this device's"), column("Server", server, "Keep the server's")),
      buttons(button("Decide later", () => close())),
    ];
  });
}

export function settingsDialog({ backup, onRestore, onLowMemory }) {
  return dialog("Settings", (close) => {
    const looks = el("div", { class: "looks" });
    const drawLooks = () => {
      const now = skins.current();
      looks.replaceChildren(
        field("Skin", choice("skin", skins.skins().map((s) => [s.name, s.label]), now.skin.name, (v) => skins.choose(v, "").then(drawLooks))),
        field("Colours", el("div", { class: "palettes" },
          el("button", { type: "button", class: "btn", "aria-pressed": String(now.auto), onclick: () => skins.choose(now.skin.name, "").then(drawLooks) }, "System"),
          ...now.skin.palettes.map((p) => {
            const b = el("button", { type: "button", class: "btn", "aria-pressed": String(!now.auto && now.palette.name === p.name), onclick: () => skins.choose(now.skin.name, p.name).then(drawLooks) },
              el("i", { class: "swatch" }), p.label);
            b.firstChild.style.background = `linear-gradient(135deg, ${p.colors.boardLight} 50%, ${p.colors.boardDark} 50%)`;
            return b;
          }))));
    };
    drawLooks();
    return [
      looks,
      field("Device name", el("input", { type: "text", maxLength: 40, value: deviceName(), "aria-label": "Device name", onchange: (e) => setting("device", e.target.value.trim()) })),
      el("label", { class: "switch" }, el("span", {}, "Low memory mode"),
        el("input", { type: "checkbox", role: "switch", checked: !!setting("lowMemory"), onchange: (e) => { setting("lowMemory", e.target.checked); onLowMemory(); } })),
      el("p", { class: "note" }, "Uses one engine instead of two. Turn it on if the app reloads by itself on a phone."),
      backup?.game && el("div", { class: "slot" }, el("div", {}, el("b", {}, "Backup"), el("span", {}, describe(backup.game)), el("small", {}, [backup.device, when(backup.updatedAt)].filter(Boolean).join(", "))),
        button("Restore", () => { close(); onRestore(); })),
      el("p", { class: "note" }, "Expected score assumes sound play by both sides. It is not your chance to beat a low-level engine."),
      buttons(button("Done", () => close(), "primary")),
    ];
  });
}
