// What the dialogs look like. They return the user's choice; app.js acts on it.
import { miniBoard } from "./board.js";
import { parseHex } from "./color.js";
import { button, buttons, dialog, el, when } from "./dom.js";
import { isOver, parseUci, replay, sanLine, signature } from "./game.js";
import { deviceName, setting } from "./local.js";
import { picker } from "./picker.js";
import * as profile from "./profile.js";
import { SLOTS } from "./records.js";
import { DEMO } from "./server.js";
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
  const pick = { side: game.side, type: game.opponent.type, level: game.opponent.level, slot: autosave ? records.freeSlot || boundSlot : "" };
  return dialog("New game", (close) => {
    const level = el("input", { type: "range", min: 0, max: 20, value: pick.level, "aria-label": "Level", oninput: () => { pick.level = +level.value; update(); } });
    const levelField = field("", level), warning = el("p", { class: "warning" }), start = button("Start", () => close(pick), "primary");
    const update = () => {
      levelField.hidden = pick.type === "none";
      levelField.firstChild.textContent = "Level " + pick.level;
      const lost = [];
      const there = pick.slot ? records.all[pick.slot].game : null;
      const kept = SLOTS.some((s) => s !== pick.slot && signature(records.all[s].game) === signature(game));
      if (game.moves.length && !isOver(game) && !kept && there?.id !== game.id) lost.push("The current game is not finished and not saved.");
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

const slotInfo = (title, r) => el("div", {}, el("b", {}, title), el("span", {}, describe(r?.game)),
  el("small", {}, [when(r?.game && r.updatedAt), r?.game && r.device].filter(Boolean).join(", ")));

export const demoDialog = () => dialog("This is a demo", (close) => [
  el("p", {}, "The board, the engine and the analysis all run in your browser. Nobody else sees your games. They survive a reload and are gone once you close this tab."),
  el("p", {}, "To keep your games and carry them between devices, host Chessign yourself."),
  buttons(el("a", { class: "btn", href: "https://github.com/Twinkle661/Chessign", target: "_blank", rel: "noopener" }, "Source code"), button("Play", () => close(), "primary")),
]);

// Asked only when every slot already holds a game.
export function slotDialog(records) {
  return dialog("Which slot to overwrite?", (close) => [
    ...SLOTS.map((slot) => el("div", { class: "slot" }, slotInfo("Slot " + slot, records.all[slot]), button("Overwrite", () => close(slot)))),
    buttons(button("Cancel", () => close())),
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

const SCHEMES = [["custom", "System"], ["custom-light", "Light"], ["custom-dark", "Dark"]];

// The player's own colour for the current skin. Light and dark each keep one; both sync with the profile.
export function colorDialog() {
  return dialog("Your colour", (close) => {
    const save = (hex) => {
      const { [skins.colorKey()]: _, ...rest } = profile.get().colors || {};
      return profile.update({ colors: hex ? { ...rest, [skins.colorKey()]: hex } : rest });
    };
    const wheel = picker(skins.color(), (hex) => { input.value = hex; valid(true); skins.preview(hex); }, save);
    const note = el("p", { class: "note", hidden: true }, "Six digits, such as #1B6EF3");
    const valid = (ok) => { note.hidden = ok; input.setAttribute("aria-invalid", String(!ok)); };
    const input = el("input", { type: "text", value: skins.color(), maxLength: 7, spellcheck: false, autocapitalize: "characters", autocomplete: "off",
      oninput: () => {
        const hex = parseHex(input.value);
        if (hex && input.value.replace("#", "").length === 6) { valid(true); wheel.set(hex); skins.preview(hex); }
      },
      onchange: () => {
        const hex = parseHex(input.value);
        valid(!!hex);
        if (hex) { input.value = hex; wheel.set(hex); save(hex); }
      } });
    const show = () => { input.value = skins.color(); valid(true); wheel.set(skins.color()); };
    return [
      choice("scheme", SCHEMES, skins.current().custom, (v) => skins.choose(skins.current().skin.name, v).then(show)),
      el("div", { class: "color" }, wheel.node, el("div", {},
        el("label", { class: "field" }, el("span", { class: "label" }, "Hex"), input), note,
        button("Reset", () => save(null).then(show)), button("Done", () => close(), "primary"))),
    ];
  }, "sheet");
}

// `on` holds what the buttons do: autosave(value), save(slot), load(slot), restore(), lowMemory().
// Actions that may ask a question close this dialog first, since only one can be open.
export function settingsDialog(records, backup, on) {
  return dialog("Settings", (close) => {
    const looks = el("div", { class: "looks" });
    // Choosing a colour happens in a dialog of its own that leaves the board in view.
    const customButton = () => {
      const { skin, custom, palette } = skins.current();
      const b = el("button", { type: "button", class: "btn", "aria-pressed": String(!!custom), onclick: async () => {
        if (!custom) await skins.choose(skin.name, "custom");
        close();
        colorDialog();
      } }, el("i", { class: "swatch" }), "Custom…");
      b.firstChild.style.background = skins.color(skin, palette.scheme);
      return b;
    };
    const drawLooks = () => {
      const now = skins.current();
      looks.replaceChildren(
        field("Skin", choice("skin", skins.skins().map((s) => [s.name, s.label]), now.skin.name, (v) => skins.choose(v, "").then(drawLooks))),
        field("Colours", el("div", { class: "palettes" },
          el("button", { type: "button", class: "btn", "aria-pressed": String(now.auto), onclick: () => skins.choose(now.skin.name, "").then(drawLooks) }, "System"),
          ...now.skin.palettes.map((p) => {
            const b = el("button", { type: "button", class: "btn", "aria-pressed": String(!now.auto && !now.custom && now.palette.name === p.name), onclick: () => skins.choose(now.skin.name, p.name).then(drawLooks) },
              el("i", { class: "swatch" }), p.label);
            b.firstChild.style.background = `linear-gradient(135deg, ${p.colors.boardLight} 50%, ${p.colors.boardDark} 50%)`;
            return b;
          }),
          now.skin.custom && customButton())));
    };
    drawLooks();

    const saves = el("section");
    const drawSaves = () => {
      const { autosave, boundSlot } = records.current;
      saves.replaceChildren(el("h3", {}, "Saves"),
        el("label", { class: "switch" }, el("span", {}, "Autosave"), el("input", { type: "checkbox", role: "switch", checked: autosave,
          onchange: async (e) => {
            if (e.target.checked && !on.canBind()) { close(); return on.autosave(true); }
            await on.autosave(e.target.checked);
            drawSaves();
          } })),
        el("p", { class: "note" }, autosave ? `Every move is saved to slot ${boundSlot}.` : `Slots change only when you press Save. The current game always ${DEMO ? "lasts until you close this tab" : "syncs"}.`),
        ...SLOTS.map((slot) => {
          const r = records.all[slot], load = button("Load", () => { close(); on.load(slot); });
          load.disabled = !r.game;
          return el("div", { class: "slot" + (slot === boundSlot ? " bound" : "") }, slotInfo("Slot " + slot, r), load, button("Save here", () => { close(); on.save(slot); }));
        }),
        backup?.game ? el("div", { class: "slot" }, slotInfo("Backup", backup), button("Restore", () => { close(); on.restore(); })) : "");
    };
    drawSaves();

    const who = el("div", { class: "profile" });
    const drawProfile = () => {
      const { name, avatar } = profile.get();
      const file = el("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
        if (!file.files[0]) return;
        try { await profile.update({ avatar: await profile.shrink(file.files[0]) }); drawProfile(); }
        catch { who.append(el("p", { class: "note" }, "This picture could not be read.")); }
      } });
      who.replaceChildren(profile.avatar(profile.name(), avatar),
        el("input", { type: "text", maxLength: 40, value: name, placeholder: profile.DEFAULT_NAME, "aria-label": "Your name",
          onchange: async (e) => { await profile.update({ name: e.target.value.trim() }); drawProfile(); } }),
        file, button(avatar ? "Remove" : "Picture", () => (avatar ? profile.update({ avatar: "" }).then(drawProfile) : file.click())));
    };
    drawProfile();
    return [
      who,
      saves,
      el("section", {}, el("h3", {}, "Appearance"), looks),
      el("section", {}, el("h3", {}, "This device"),
      !DEMO && field("Device name", el("input", { type: "text", maxLength: 40, value: deviceName(), "aria-label": "Device name", onchange: (e) => setting("device", e.target.value.trim()) })),
      el("label", { class: "switch" }, el("span", {}, "Low memory mode"),
        el("input", { type: "checkbox", role: "switch", checked: !!setting("lowMemory"), onchange: (e) => { setting("lowMemory", e.target.checked); on.lowMemory(); } })),
      el("p", { class: "note" }, "Uses one engine instead of two. Turn it on if the app reloads by itself on a phone.")),
      el("p", { class: "note" }, "Expected score assumes sound play by both sides. It is not your chance to beat a low-level engine."),
      buttons(button("Done", () => close(), "primary")),
    ];
  });
}
