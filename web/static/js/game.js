// Pure functions on a game: { id, createdAt, moves (UCI), side, opponent, result, analysis }.
import { Chess } from "../vendor/chess.js";

export const START_FEN = new Chess().fen();
export const DEPTH = 18; // ratings use this depth only, so every device rates a move alike

// Centipawn loss limits, from best to worst.
export const RATINGS = [
  { key: "best", label: "Best", max: 10, icon: "★", sym: "" },
  { key: "good", label: "Good", max: 50, icon: "✓", sym: "" },
  { key: "inaccuracy", label: "Inaccuracy", max: 100, icon: "?!", sym: "?!" },
  { key: "mistake", label: "Mistake", max: 250, icon: "?", sym: "?" },
  { key: "blunder", label: "Blunder", max: Infinity, icon: "??", sym: "??" },
];

export function newGame({ side = "w", type = "stockfish", level = 5 } = {}) {
  return {
    id: randomId(),
    createdAt: new Date().toISOString(),
    moves: [],
    side,
    opponent: { type, level },
    result: "*",
    analysis: [],
  };
}

// crypto.randomUUID exists only on HTTPS and localhost.
function randomId() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const parseUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

// The position after `ply` moves. Played from the start, so repetitions are known.
export function replay(moves, ply = moves.length) {
  const c = new Chess();
  for (let i = 0; i < ply; i++) c.move(parseUci(moves[i]));
  return c;
}

export function outcome(c) {
  if (c.isCheckmate()) return { result: c.turn() === "w" ? "0-1" : "1-0", reason: "Checkmate" };
  if (c.isStalemate()) return { result: "1/2-1/2", reason: "Stalemate" };
  if (c.isThreefoldRepetition()) return { result: "1/2-1/2", reason: "Draw by repetition" };
  if (c.isInsufficientMaterial()) return { result: "1/2-1/2", reason: "Draw, not enough material" };
  if (c.isDrawByFiftyMoves()) return { result: "1/2-1/2", reason: "Draw by the fifty-move rule" };
  return { result: "*", reason: "" };
}

export const turnAt = (ply) => (ply % 2 ? "b" : "w");
export const isOver = (g) => g.result !== "*";
export const engineToMove = (g) =>
  g.opponent.type === "stockfish" && !isOver(g) && turnAt(g.moves.length) !== g.side;

// Replace the moves; cached analysis is kept for the part that did not change.
export function setMoves(g, moves) {
  let same = 0;
  while (same < moves.length && moves[same] === g.moves[same]) same++;
  g.analysis = g.analysis.slice(0, same + 1);
  g.moves = moves;
  g.result = outcome(replay(moves)).result;
}

// How many moves "Undo" takes back: the player's own move, plus the engine's reply if there was one.
export function undoCount(g) {
  const n = g.moves.length;
  if (g.opponent.type === "none") return Math.min(n, 1);
  const last = turnAt(n - 1) === g.side ? 1 : 2;
  return n >= last ? last : 0;
}

// The moves of the round that ends at `ply`: the player's move and the engine's reply, or White's and Black's on a study board.
export function roundAt(g, ply) {
  const second = g.opponent.type === "none" ? "b" : g.side === "w" ? "b" : "w";
  return (ply > 1 && turnAt(ply - 1) === second ? [ply - 1, ply] : [ply]).filter((k) => k > 0);
}

// Everything two devices can disagree on. Analysis is only a cache.
export const signature = (g) =>
  g ? JSON.stringify([g.id, g.moves, g.side, g.opponent.type, g.opponent.level, g.result]) : "";

export const isFinal = (e) => !!e && (e.over || e.depth >= DEPTH);

// ---------- evaluation (always from White's view) ----------
export function centipawns(e) {
  if (e.over) return e.over === "1-0" ? 3000 : e.over === "0-1" ? -3000 : 0;
  if (e.mate != null) return e.mate > 0 ? 3000 - e.mate : -3000 - e.mate;
  return Math.max(-1500, Math.min(1500, e.cp));
}

export function formatEval(e) {
  if (!e) return "…";
  if (e.over) return e.over === "1/2-1/2" ? "½–½" : e.over;
  if (e.mate != null) return (e.mate > 0 ? "#" : "#-") + Math.abs(e.mate);
  return (e.cp > 0 ? "+" : "") + (e.cp / 100).toFixed(2);
}

// White's expected score in percent: an estimate that assumes sound play by both sides.
export function expected(e) {
  if (!e) return 50;
  if (e.over) return { "1-0": 100, "0-1": 0 }[e.over] ?? 50;
  if (e.mate != null) return e.mate > 0 ? 100 : 0;
  return 100 / (1 + Math.exp(-0.004 * e.cp));
}

// Rating of the move that led to position k, or null until both positions are fully analysed.
export function rate(g, k) {
  const before = g.analysis[k - 1], after = g.analysis[k];
  if (k < 1 || !isFinal(before) || !isFinal(after)) return null;
  const sign = turnAt(k - 1) === "w" ? 1 : -1;
  const played = g.moves[k - 1] === before.best;
  const loss = played ? 0 : Math.max(0, sign * (centipawns(before) - centipawns(after)));
  return { ...RATINGS.find((r) => loss <= r.max), loss, better: played ? null : sanLine(g.moves.slice(0, k - 1), [before.best], false) };
}

// ---------- text ----------
export const moveNumber = (k) => Math.ceil(k / 2) + (k % 2 ? ". " : "… ");

export function sanLine(moves, line, numbered = true) {
  const c = replay(moves), out = [];
  for (let i = 0; i < line.length; i++) {
    const k = moves.length + i + 1;
    let m;
    try { m = c.move(parseUci(line[i])); } catch { break; }
    out.push((numbered && (k % 2 || i === 0) ? moveNumber(k) : "") + m.san);
  }
  return out.join(" ");
}

export const sans = (moves) => replay(moves).history();

const SIDE = { w: "White", b: "Black" };

function pieceList(c) {
  return ["w", "b"].map((color) => {
    const mine = c.board().flat().filter((p) => p && p.color === color);
    const parts = [..."kqrbn"].flatMap((t) => mine.filter((p) => p.type === t).map((p) => t.toUpperCase() + p.square));
    const pawns = mine.filter((p) => p.type === "p").map((p) => p.square).sort();
    if (pawns.length) parts.push("pawns " + pawns.join(" "));
    return SIDE[color] + ": " + parts.join(", ");
  }).join(" | ");
}

// The text behind "Copy": plain facts about the position at `ply`, with no instructions to whoever reads it.
export function summary(g, ply = g.moves.length) {
  const moves = g.moves.slice(0, ply), c = replay(moves), e = g.analysis[ply], names = sans(g.moves);
  const L = [];
  L.push("Moves: " + (sanLine([], moves) || "(starting position)"));
  if (ply < g.moves.length) L.push("Looking back; the game went on: " + sanLine(moves, g.moves.slice(ply)));
  L.push(`Position, ${SIDE[c.turn()]} to move: ${pieceList(c)}`);
  L.push("FEN: " + c.fen());
  L.push(g.opponent.type === "stockfish"
    ? `Player: ${SIDE[g.side]} | Opponent: Stockfish level ${g.opponent.level} of 20`
    : "Player: both sides (study board)");

  const describe = (k) => {
    const r = rate(g, k);
    let note = "not rated yet";
    if (r) note = r.label + (r.key !== "best" ? `, lost ${(r.loss / 100).toFixed(2)}, engine preferred ${r.better}` : "");
    return `${moveNumber(k)}${names[k - 1]} (${note})`;
  };
  let mine = ply;
  if (g.opponent.type === "stockfish") while (mine > 0 && turnAt(mine - 1) !== g.side) mine--;
  if (mine > 0) L.push("Player's last move: " + describe(mine));
  if (mine < ply) L.push(`Engine replied: ${moveNumber(ply)}${names[ply - 1]}`);

  const flagged = [];
  for (let k = 1; k <= ply; k++) {
    const r = rate(g, k);
    if (r?.sym) flagged.push(`${moveNumber(k)}${names[k - 1]}${r.sym} (−${(r.loss / 100).toFixed(2)}, better ${r.better})`);
  }
  if (flagged.length) L.push("Flagged moves: " + flagged.join("; "));

  const end = outcome(c);
  if (end.reason) L.push(`Game over: ${end.reason}, ${end.result}`);
  else if (e) {
    L.push(`Eval: ${formatEval(e)} (White's view, depth ${e.depth}${isFinal(e) ? "" : ", still analysing"}); White's expected score ≈ ${Math.round(expected(e))}%`);
    e.lines.forEach((l, i) => L.push(`Engine line ${i + 1}: ${formatEval(l)}  ${sanLine(moves, l.pv.slice(0, 6))}`));
  } else L.push("Eval: not available yet");
  return L.join("\n");
}
