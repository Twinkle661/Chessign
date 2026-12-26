// Ties the game, the engines, storage and the page together.
import { Board } from "./board.js";
import { conflictDialog, copyDialog, demoDialog, describe, newGameDialog, promotionDialog, settingsDialog, slotDialog } from "./dialogs.js";
import { $, confirm, el, toast } from "./dom.js";
import { Analyser, Engine, opponentLimit } from "./engine.js";
import * as G from "./game.js";
import { setting } from "./local.js";
import * as profile from "./profile.js";
import { Records, SLOTS } from "./records.js";
import { DEMO } from "./server.js";
import * as skins from "./skins.js";

const records = new Records();
const game = () => records.current.game;
const COLOR = { w: "White", b: "Black" };

let view = null;       // ply being looked at, or null for the latest position
let thinking = null;   // the opponent's running search
let engineError = "";
const board = new Board($("board"), onBoardMove);
const analyser = new Analyser(onAnalysis);
const shownPly = () => view ?? game().moves.length;

// ---------- engines ----------
let opponent, crashes = 0;

function startEngines() {
  cancelOpponent();
  analyser.stop();
  for (const e of new Set([opponent, analyser.engine])) e?.close();
  opponent = watch(new Engine());
  analyser.setEngine(setting("lowMemory") ? opponent : watch(new Engine()));
  opponentTurn();
}

function watch(engine) {
  engine.ready.then(() => { if (!engine.dead) setEngineError(""); }, () => {});
  const fail = engine.fail;
  engine.fail = (msg) => {
    if (engine.dead) return;
    fail(msg);
    if (engine === analyser.engine && engine !== opponent) { // analysis can share the opponent's engine
      analyser.setEngine(opponent);
      return;
    }
    if (++crashes <= 2) setTimeout(startEngines, 1000);
    else setEngineError(msg);
  };
  return engine;
}

function setEngineError(msg) {
  engineError = msg;
  records.engineFailed = !!msg;
  render();
  if (msg) records.push();
}

const sharing = () => analyser.engine === opponent;

async function opponentTurn() {
  if (thinking || !G.engineToMove(game()) || !opponent || opponent.dead) return;
  const g = game();
  if (sharing()) analyser.pause();
  const search = thinking = opponent.search({ moves: [...g.moves], limit: opponentLimit(g.opponent.level), skill: g.opponent.level });
  render();
  let r;
  try { r = await search.done; } catch { r = { cancelled: true }; }
  if (thinking !== search) return; // cancelled, and maybe replaced
  thinking = null;
  if (sharing() && !document.hidden) analyser.resume();
  if (r.cancelled || game() !== g) return render();
  play(r.best);
}

function cancelOpponent() {
  thinking?.cancel();
  thinking = null;
  if (sharing() && !document.hidden) analyser.resume();
}

function onAnalysis(g, ply, evaluation) {
  if (g !== game()) return;
  g.analysis[ply] = evaluation;
  if (G.isFinal(evaluation)) records.cacheAnalysis();
  render();
}

// ---------- changes to the game ----------
function commit() {
  view = null;
  records.changed("current").catch(storageFailed);
  refresh();
}

// After the game object or its moves changed, from here or from elsewhere.
function refresh() {
  if (view !== null && view >= game().moves.length) view = null;
  render();
  analyser.focus(game(), shownPly());
  opponentTurn();
}

const storageFailed = (e) => toast("This device could not save the game: " + e.message);

function play(uci) {
  G.setMoves(game(), [...game().moves, uci]);
  commit();
}

function movable() {
  const g = game();
  if (view !== null || G.isOver(g)) return null;
  const turn = G.turnAt(g.moves.length);
  return g.opponent.type === "none" || turn === g.side ? turn : null;
}

async function onBoardMove({ from, to }) {
  const g = game(), before = G.signature(g), piece = G.replay(g.moves).get(from);
  let promotion = "";
  if (piece.type === "p" && (to[1] === "8" || to[1] === "1")) {
    promotion = await promotionDialog(piece.color);
    if (!promotion || G.signature(game()) !== before) return;
  }
  play(from + to + promotion);
}

async function undo() {
  const g = game();
  let keep = g.moves.length - G.undoCount(g);
  if (view !== null) {
    const gone = g.moves.length - view, before = G.signature(g);
    keep = view;
    if (!await confirm("Continue from here?", `This removes the ${gone} ${gone === 1 ? "move" : "moves"} after this position.`, "Continue")) return;
    if (G.signature(game()) !== before) return;
  }
  cancelOpponent();
  G.setMoves(game(), game().moves.slice(0, keep));
  commit();
}

// Every game that is replaced by another one passes through here.
// Nothing keeps old games yet; an archive would store `game` from this one place (docs/SPEC.md, section 10).
function closeGame(game) {} // eslint-disable-line no-unused-vars

function replaceGame(next, boundSlot, autosave = records.current.autosave) {
  cancelOpponent();
  if (next.id !== game().id) closeGame(game());
  Object.assign(records.current, { game: next, boundSlot, autosave });
  commit();
}

async function startNew() {
  const pick = await newGameDialog(records);
  if (pick) replaceGame(G.newGame(pick), pick.slot);
}

function setLevel(step) {
  const o = game().opponent, level = Math.max(0, Math.min(20, o.level + step));
  if (level === o.level) return;
  o.level = level;
  const looking = view;
  commit();
  if (looking !== null) show(looking);
}

// Against Stockfish the engine takes over the other colour; on a study board this only turns the board.
function switchSides() {
  cancelOpponent();
  game().side = game().side === "w" ? "b" : "w";
  const looking = view;
  commit();
  if (looking !== null) show(looking);
}

// ---------- saves ----------
const slotGame = (slot) => records.all[slot].game;
const isOther = (slot) => slotGame(slot)?.moves.length && slotGame(slot).id !== game().id;
const askOverwrite = (slot) => confirm(`Overwrite slot ${slot}?`, `It holds another game: ${describe(slotGame(slot))}.`, "Overwrite");

// The Save button: into this game's own slot, else a free one, else the player picks.
async function save() {
  const cur = records.current;
  const own = cur.boundSlot && !isOther(cur.boundSlot) ? cur.boundSlot : "";
  const slot = own || records.freeSlot || await slotDialog(records);
  if (slot) await writeSlot(slot);
}

async function saveTo(slot) {
  if (!isOther(slot) || await askOverwrite(slot)) await writeSlot(slot);
}

async function writeSlot(slot) {
  const cur = records.current;
  cur.boundSlot = slot; // part of the current game's record; with autosave on, changed() also writes the slot
  await records.changed("current");
  if (!cur.autosave) await records.copyToSlot(slot);
  toast("Saved to slot " + slot);
}

async function loadFrom(slot) {
  const saved = SLOTS.some((s) => G.signature(slotGame(s)) === G.signature(game()));
  if (game().moves.length && !saved && !await confirm(`Load slot ${slot}?`, "The current game has moves that are not saved in any slot. They will be lost.", "Load")) return;
  replaceGame(structuredClone(slotGame(slot)), slot);
}

const autosaveSlot = () => {
  const { boundSlot } = records.current;
  return boundSlot && !isOther(boundSlot) ? boundSlot : records.freeSlot;
};

async function setAutosave(on) {
  const cur = records.current;
  if (on) {
    const slot = autosaveSlot() || await slotDialog(records);
    if (!slot) return;
    cur.boundSlot = slot;
  }
  cur.autosave = on;
  await records.changed("current");
}

// ---------- sync ----------
const STATUS = { starting: "Connecting", synced: "Synced", pending: "Waiting to upload", offline: "Offline", conflict: "Choose a version", login: "Sign in again", error: "Sync failed", demo: "Demo" };

async function settleConflicts() {
  // One answer can settle several records, and new conflicts can arrive meanwhile, so look again each time.
  for (let name; (name = records.conflicts[0]);) {
    const seen = records.all[name].conflict.rev;
    const keepLocal = await conflictDialog(name, records.all[name]);
    if (keepLocal === undefined) return;
    if (records.all[name].conflict?.rev !== seen) continue; // the server moved on: show the new state
    if (name === "current") cancelOpponent();
    await records.resolve(name, keepLocal);
    refresh();
  }
}

let settling = false;
async function openConflicts() {
  if (settling) return;
  settling = true;
  try { await settleConflicts(); } finally { settling = false; }
}

records.addEventListener("conflict", openConflicts);
records.addEventListener("status", renderStatus);
records.addEventListener("adopt", () => { cancelOpponent(); view = null; refresh(); });
records.addEventListener("change", () => { cancelOpponent(); refresh(); });

function syncAll() {
  records.sync();
  profile.sync();
}

function onStatusClick() {
  if (records.status === "demo") demoDialog();
  else if (records.status === "conflict") openConflicts();
  else if (records.status === "login") location.href = "reauth";
  else {
    if (records.status === "error") toast(records.error);
    syncAll();
  }
}

async function openSettings() {
  settingsDialog(records, await records.backup(), {
    canBind: () => !!autosaveSlot(),
    autosave: setAutosave,
    save: saveTo,
    load: loadFrom,
    restore: restoreBackup,
    lowMemory: () => { crashes = 0; startEngines(); },
  });
}

async function restoreBackup() {
  const { game: old } = await records.backup();
  const kept = SLOTS.some((s) => G.signature(slotGame(s)) === G.signature(game()));
  if (game().moves.length && !kept && !await confirm("Restore the backup?", "It replaces the current game, which is not saved in any slot.", "Restore")) return;
  // Into a free slot only, so that restoring never overwrites a save.
  const slot = records.current.autosave ? records.freeSlot : "";
  replaceGame(old, slot, !!slot);
  if (!slot) toast("Restored. Autosave is off, so press Save to keep it in a slot.");
}

async function copy() {
  const text = G.summary(game(), shownPly());
  try {
    await navigator.clipboard.writeText(text); // must run directly in the tap; missing without HTTPS
    toast("Copied");
  } catch { copyDialog(text); }
}

// ---------- page ----------
function show(ply) {
  const n = game().moves.length;
  ply = Math.max(0, Math.min(n, ply));
  view = ply === n ? null : ply;
  render();
  analyser.focus(game(), ply);
}

function render() {
  const g = game(), n = g.moves.length, ply = shownPly(), study = g.opponent.type === "none";
  const chess = G.replay(g.moves, ply), detailed = $("details").checked;
  const last = ply ? G.parseUci(g.moves[ply - 1]) : null;
  const badges = (detailed ? G.roundAt(g, ply) : []).map((k) => ({ square: G.parseUci(g.moves[k - 1]).to, rating: G.rate(g, k) })).filter((b) => b.rating);
  board.draw({ chess, side: g.side, movable: movable(), last: last && [last.from, last.to], badges });

  $("opp-name").textContent = study ? "Study board" : "Stockfish";
  $("opp-avatar").hidden = study;
  $("opp-side").textContent = study ? "You move both sides" : COLOR[g.side === "w" ? "b" : "w"];
  $("level").hidden = study;
  const swap = study ? "Flip board" : "Switch sides";
  $("flip").title = swap;
  $("flip").setAttribute("aria-label", swap);
  $("flip").disabled = !study && G.isOver(g);
  $("level-value").textContent = "Lv " + g.opponent.level;
  $("level").firstElementChild.disabled = g.opponent.level <= 0;
  $("level").lastElementChild.disabled = g.opponent.level >= 20;
  $("player-side").textContent = study ? COLOR[g.side] + " at the bottom" : COLOR[g.side];
  $("turn").textContent = turnText(g, chess);

  const e = g.analysis[ply], white = G.expected(e);
  $("bar").classList.toggle("flipped", g.side === "b");
  // Until this position has a value, the bar keeps the one before instead of jumping to the middle.
  const latest = g.analysis.slice(0, ply + 1).reverse().find(Boolean);
  $("bar").style.setProperty("--white", G.expected(latest) + "%"); // skins decide which way the bar runs
  $("bar").setAttribute("aria-label", "Evaluation " + G.formatEval(e));

  $("prev").disabled = ply === 0;
  $("next").disabled = ply === n;
  $("undo").textContent = view === null ? "Undo" : "Continue here";
  $("undo").disabled = view === null && !G.undoCount(g);

  $("analysis").hidden = $("history").hidden = !detailed;
  if (detailed) renderDetails(g, ply, e, white);
}

function turnText(g, chess) {
  if (view !== null) return `Move ${view} of ${g.moves.length}`;
  const end = G.outcome(chess);
  if (end.reason) {
    if (end.result === "1/2-1/2" || g.opponent.type === "none") return `${end.reason}, ${end.result}`;
    return `${end.reason}, you ${(end.result === "1-0") === (g.side === "w") ? "won" : "lost"}`;
  }
  const check = chess.inCheck() ? ", check" : "";
  if (G.engineToMove(g)) return engineError ? "Engine unavailable" : "Engine is thinking";
  return (g.opponent.type === "none" ? COLOR[chess.turn()] + " to move" : "Your move") + check;
}

function renderDetails(g, ply, e, white) {
  $("eval").textContent = G.formatEval(e);
  $("expected").textContent = e && !e.over ? `Expected score ${Math.round(g.side === "w" ? white : 100 - white)}%` : "";
  $("depth").textContent = engineError || (!e ? "Analysing" : e.over ? "" : G.isFinal(e) ? "Depth " + e.depth : `Depth ${e.depth}, going deeper`);
  const before = g.moves.slice(0, ply);
  $("lines").replaceChildren(...(e?.lines || []).map((l) => el("li", {}, el("b", {}, G.formatEval(l)), el("span", {}, G.sanLine(before, l.pv.slice(0, 6))))));

  const names = G.sans(g.moves);
  $("moves").replaceChildren(...(names.length ? names.map((san, i) => {
    const k = i + 1, r = G.rate(g, k);
    return el("button", { type: "button", class: "mv" + (k === ply ? " now" : ""), "aria-label": `${G.moveNumber(k)}${san}${r ? ", " + r.label : ""}`, onclick: () => show(k) },
      k % 2 ? el("small", {}, Math.ceil(k / 2) + ".") : null, san, el("i", { class: "dot " + (r?.key || "") }));
  }) : [el("span", { class: "note" }, "No moves yet")]));
  const now = $("moves").querySelector(".now"), box = $("moves");
  if (now) box.scrollTop = now.offsetTop - box.offsetTop - box.clientHeight / 2;
}

function renderProfile() {
  skins.setColors(profile.get().colors);
  $("player-name").textContent = profile.name();
  $("player-avatar").replaceChildren(profile.avatar(profile.name(), profile.get().avatar));
}

function renderStatus() {
  const b = $("status");
  b.textContent = STATUS[records.status];
  b.dataset.status = records.status;
}

// ---------- start ----------
async function main() {
  $("details").checked = !!setting("detailed");
  $("legend").append(...G.RATINGS.map((r) => el("li", {}, el("i", { class: "dot " + r.key }), r.label)));
  $("opp-avatar").append(profile.avatar("Stockfish"));
  await Promise.all([records.load(), profile.init(renderProfile), skins.init(() => { if (records.all) render(); })]);
  await skins.setColors(profile.get().colors); // before the page shows, or it would flash the standard colour
  render();
  renderProfile();
  renderStatus();
  document.body.hidden = false;

  $("settings").onclick = openSettings;
  $("status").onclick = onStatusClick;
  $("prev").onclick = () => show(shownPly() - 1);
  $("next").onclick = () => show(shownPly() + 1);
  $("undo").onclick = undo;
  $("copy").onclick = copy;
  $("save").onclick = () => save().catch(storageFailed);
  $("new").onclick = startNew;
  $("flip").onclick = switchSides;
  $("level").onclick = (e) => { const s = e.target.closest("[data-step]"); if (s) setLevel(+s.dataset.step); };
  $("details").onchange = () => { setting("detailed", $("details").checked); render(); };
  addEventListener("keydown", (e) => {
    if ($("dialog").open || e.target.matches("input, textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft") show(shownPly() - 1);
    else if (e.key === "ArrowRight") show(shownPly() + 1);
    else return;
    e.preventDefault();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return analyser.pause();
    if (!(sharing() && thinking)) analyser.resume();
    syncAll();
  });
  addEventListener("online", () => syncAll());
  syncAll();

  startEngines();
  analyser.focus(game(), shownPly());
  if (!DEMO) navigator.storage?.persist?.();
  registerWorker();
}

function registerWorker() {
  if (!navigator.serviceWorker) return;
  let reloading = false;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadWorker && !reloading) { reloading = true; location.reload(); }
  });
  navigator.serviceWorker.register("sw.js").then((reg) => {
    const offer = (w) => toast("A new version is ready", { label: "Reload", run: () => w.postMessage("activate") });
    if (reg.waiting && hadWorker) offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) offer(w); });
    });
  }, () => {});
}

main().catch((e) => {
  document.body.hidden = false;
  toast("Chessign could not start: " + e.message);
});
