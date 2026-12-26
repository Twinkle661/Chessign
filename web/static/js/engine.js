// Stockfish in Web Workers: one instance plays, the other analyses.
import { DEPTH, isFinal, outcome, replay } from "./game.js";

const SCRIPT = "engine/stockfish-19-lite-single.js";
const WASM = new URL("engine/stockfish-19-lite-single.wasm", document.baseURI).href;
const QUICK_DEPTH = 8; // shown at once, so the evaluation bar follows the move
const FIRST_DEPTH = 14; // from here on every depth is shown, up to DEPTH
const PV_LENGTH = 8;

export class Engine {
  constructor() {
    this.queue = Promise.resolve();
    this.onLine = null;
    this.ready = new Promise((resolve, reject) => {
      this.fail = (msg) => { this.dead = true; this.worker.terminate(); reject(new Error(msg)); this.onDeath?.(new Error(msg)); };
      this.worker = new Worker(`${SCRIPT}#${encodeURIComponent(WASM)}`);
      const timer = setTimeout(() => this.fail("The engine took too long to start"), 60000);
      this.worker.onerror = (e) => { e.preventDefault?.(); clearTimeout(timer); this.fail(e.message || "The engine stopped"); };
      this.worker.onmessage = ({ data }) => {
        if (typeof data !== "string") return;
        if (data === "uciok") this.send("isready");
        else if (data === "readyok") { clearTimeout(timer); resolve(); }
        else this.onLine?.(data);
      };
      this.send("uci");
    });
    this.ready.catch(() => {});
  }

  send(cmd) { this.worker.postMessage(cmd); }
  close() { this.dead = true; this.worker.terminate(); }

  // One search at a time. `done` resolves with { cancelled, best, lines, depth }.
  search({ moves, limit, skill = 20, multipv = 1, onUpdate }) {
    const job = { cancelled: false, running: false };
    const run = async () => {
      await this.ready;
      if (job.cancelled) return { cancelled: true };
      return new Promise((resolve, reject) => {
        const white = moves.length % 2 === 0, lines = [];
        let depth = 0;
        this.onDeath = reject;
        this.onLine = (text) => {
          if (text.startsWith("bestmove")) {
            this.onLine = this.onDeath = null;
            job.running = false;
            resolve({ cancelled: job.cancelled, best: text.split(" ")[1], lines, depth });
            return;
          }
          const info = parseInfo(text, white);
          if (!info) return;
          lines[info.index] = info.line;
          if (info.index === 0) depth = info.depth;
          // The last line of a depth completes it.
          if (!job.cancelled) onUpdate?.({ depth, lines: lines.filter(Boolean), last: info.index });
        };
        job.running = true;
        this.send("setoption name Skill Level value " + skill);
        this.send("setoption name MultiPV value " + multipv);
        this.send("position startpos" + (moves.length ? " moves " + moves.join(" ") : ""));
        this.send("go " + limit);
      });
    };
    const done = this.queue.then(run);
    this.queue = done.catch(() => {});
    return {
      done,
      cancel: () => { job.cancelled = true; if (job.running && !this.dead) this.send("stop"); },
    };
  }
}

function parseInfo(text, white) {
  if (!text.startsWith("info") || /(lower|upper)bound/.test(text)) return null;
  const m = /\bdepth (\d+).*?(?:multipv (\d+) )?score (cp|mate) (-?\d+).* pv (.+)/.exec(text);
  if (!m) return null;
  const v = white ? +m[4] : -m[4];
  return { depth: +m[1], index: (+m[2] || 1) - 1, line: { [m[3]]: v, pv: m[5].trim().split(" ").slice(0, PV_LENGTH) } };
}

// A fixed amount of work rather than time, so a level is equally strong on every device.
export const opponentLimit = (level) => "nodes " + (130000 + 17000 * level);

// Works through the positions of a game: the one on screen first, then the latest ones back to the start.
export class Analyser {
  constructor(onResult) {
    this.onResult = onResult; // (game, ply, evaluation)
    this.paused = false;
  }

  setEngine(engine) { this.engine = engine; this.stop(); this.next(); }
  pause() { this.paused = true; this.stop(); }
  resume() { this.paused = false; this.next(); }
  stop() { this.job?.cancel(); this.job = null; }

  // Call after any change of game, moves or viewed position.
  focus(game, ply) {
    this.game = game;
    this.ply = ply;
    if (this.job && (this.job.ply !== ply || !this.job.valid())) this.stop();
    this.next();
  }

  pick() {
    const g = this.game, order = [this.ply];
    for (let k = g.moves.length; k >= 0; k--) order.push(k);
    return order.find((k) => !isFinal(g.analysis[k]));
  }

  next() {
    if (this.job || this.paused || !this.game || !this.engine || this.engine.dead) return;
    const game = this.game, ply = this.pick();
    if (ply === undefined) return;
    const moves = game.moves.slice(0, ply), key = moves.join();
    const valid = () => this.game === game && game.moves.slice(0, ply).join() === key;

    const end = outcome(replay(moves));
    if (end.reason) {
      this.onResult(game, ply, { over: end.result, lines: [], best: null });
      return this.next();
    }
    const search = this.engine.search({
      moves, limit: "depth " + DEPTH, multipv: 3,
      onUpdate: ({ depth, lines, last }) => {
        if ((depth < FIRST_DEPTH && depth !== QUICK_DEPTH) || depth >= DEPTH || last !== lines.length - 1 || !valid()) return;
        this.onResult(game, ply, evaluation(lines, lines[0].pv[0], depth));
      },
    });
    const job = this.job = { ply, valid, cancel: search.cancel };
    search.done.then((r) => {
      if (this.job === job) this.job = null;
      // The engine can report a mate before it reaches the full depth; the search is complete all the same.
      if (!r.cancelled && valid()) this.onResult(game, ply, evaluation(r.lines, r.best, DEPTH));
      this.next();
    }, () => { if (this.job === job) this.job = null; });
  }
}

function evaluation(lines, best, depth) {
  const { cp, mate } = lines[0];
  return { cp, mate, best, depth, lines: lines.map((l) => ({ ...l })) };
}
