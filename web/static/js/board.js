// The board: draws a position and turns taps, drags and keys into moves.
import { el } from "./dom.js";
import { piece } from "./skins.js";

const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const DRAG_START = 6; // pixels

export function squares(side) {
  const files = [..."abcdefgh"], ranks = [..."87654321"];
  if (side === "b") { files.reverse(); ranks.reverse(); }
  return ranks.flatMap((r) => files.map((f) => f + r));
}

const isLight = (sq) => (sq.charCodeAt(0) + +sq[1]) % 2 === 1; // a1 is dark

// A small, read-only picture of a position.
export function miniBoard(chess, side, last) {
  return el("div", { class: "board mini", "aria-hidden": "true" }, ...squares(side).map((sq) => {
    const p = chess.get(sq);
    return el("div", { class: `sq ${isLight(sq) ? "light" : "dark"}${last?.includes(sq) ? " hl" : ""}` }, p && piece(p.type, p.color));
  }));
}

export class Board {
  // onMove({ from, to }) is called for legal moves only.
  constructor(root, onMove) {
    this.root = root;
    this.onMove = onMove;
    root.addEventListener("click", (e) => {
      if (this.dragged) { this.dragged = false; return; }
      const sq = e.target.closest?.(".sq")?.dataset.sq;
      if (sq) this.tap(sq);
    });
    root.addEventListener("pointerdown", (e) => this.press(e));
  }

  // view: { chess, side, last: [from, to], movable: "w" | "b" | null, badges: [{ square, rating }] in the order played }
  draw(view) {
    if (view.side !== this.side) this.build(view.side);
    if (view.chess.fen() !== this.view?.chess.fen() || view.movable !== this.view?.movable) this.selected = null;
    this.view = view;
    const targets = this.selected ? this.targets(this.selected) : [];
    for (const [sq, n] of Object.entries(this.cells)) {
      const p = view.chess.get(sq), target = targets.includes(sq);
      n.classList.toggle("hl", !!view.last?.includes(sq));
      n.classList.toggle("sel", sq === this.selected);
      n.classList.toggle("move", target && !p);
      n.classList.toggle("take", target && !!p);
      n.classList.toggle("own", !!p && p.color === view.movable);
      n.setAttribute("aria-label", sq + (p ? ` ${p.color === "w" ? "white" : "black"} ${NAMES[p.type]}` : ""));
      n.querySelectorAll(".piece, .badge").forEach((x) => x.remove());
      if (p) n.append(piece(p.type, p.color));
      // After a recapture both moves of a round end here: the first one's badge goes to the left.
      view.badges.filter((b) => b.square === sq).forEach(({ rating }, i, all) =>
        n.append(el("span", { class: `badge ${rating.key}${i < all.length - 1 ? " first" : ""}` }, rating.icon)));
    }
  }

  build(side) {
    this.side = side;
    this.cells = {};
    this.root.replaceChildren(...squares(side).map((sq, i) => this.cells[sq] = el("button",
      { type: "button", class: `sq ${isLight(sq) ? "light" : "dark"}`, "data-sq": sq },
      i % 8 === 0 && el("span", { class: "rank" }, sq[1]),
      i >= 56 && el("span", { class: "file" }, sq[0]))));
  }

  owns(sq) { const p = this.view.chess.get(sq); return !!p && p.color === this.view.movable; }
  targets(sq) { return this.view.chess.moves({ square: sq, verbose: true }).map((m) => m.to); }

  tap(sq) {
    if (this.selected && this.targets(this.selected).includes(sq)) return this.move(this.selected, sq);
    this.selected = this.owns(sq) && this.selected !== sq ? sq : null;
    this.draw(this.view);
  }

  move(from, to) {
    this.selected = null;
    this.draw(this.view);
    this.onMove({ from, to });
  }

  press(e) {
    const from = e.target.closest?.(".sq")?.dataset.sq;
    this.dragged = false;
    if (!from || e.button || !e.isPrimary || !this.owns(from)) return;
    let ghost;
    const at = (ev) => { ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -50%)`; };
    const onMove = (ev) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < DRAG_START) return;
        this.dragged = true;
        this.selected = from;
        this.draw(this.view);
        const p = this.view.chess.get(from), size = this.cells[from].offsetWidth;
        ghost = el("div", { class: "ghost" }, piece(p.type, p.color));
        ghost.style.width = ghost.style.height = size + "px";
        document.body.append(ghost);
        this.cells[from].classList.add("lifted");
      }
      at(ev);
    };
    const finish = (ev) => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", finish);
      removeEventListener("pointercancel", finish);
      if (!ghost) return;
      ghost.remove();
      this.cells[from].classList.remove("lifted");
      setTimeout(() => { this.dragged = false; }); // a click, if any, comes first
      const to = ev.type === "pointerup" && document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".board .sq")?.dataset.sq;
      if (to && this.selected === from && this.targets(from).includes(to)) this.move(from, to);
    };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", finish);
    addEventListener("pointercancel", finish);
  }
}
