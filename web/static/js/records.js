// The four records on this device and their sync with the server.
//
// A record is { game, updatedAt, device, autosave, boundSlot } plus sync state:
//   baseRev   server revision this copy was last equal to
//   dirty     changed here since then
//   conflict  the server's record, when both sides changed
import { engineToMove, newGame, signature } from "./game.js";
import { deviceName, read, write } from "./local.js";

export const SLOTS = ["1", "2", "3"];
const NAMES = ["current", ...SLOTS];
const RETRY = 30000; // ms
const clone = (v) => structuredClone(v);
const blank = () => ({ game: null, updatedAt: null, device: "", autosave: false, boundSlot: "", baseRev: 0, dirty: false, conflict: null });
const same = (a, b) => signature(a.game) === signature(b.game) && !!a.autosave === !!b.autosave && (a.boundSlot || "") === (b.boundSlot || "");

export class Records extends EventTarget {
  // Events: "adopt" (current game was replaced), "conflict", "status", "change" (another tab wrote).
  status = "synced"; // synced | pending | offline | conflict | login | error
  error = "";

  async load() {
    await this.reload();
    // Starts clean, so a first visit takes the server's game instead of competing with it.
    if (!this.current.game) { this.current.game = newGame(); await this.save("current"); }
    this.channel = new BroadcastChannel("chessign");
    this.channel.onmessage = async () => { await this.reload(); this.emit("change"); };
  }

  async reload() {
    this.all = Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, { ...blank(), ...(await read(n)) }])));
  }

  get current() { return this.all.current; }
  get conflicts() { return NAMES.filter((n) => this.all[n].conflict); }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  async save(name) { await write(name, clone(this.all[name])); this.channel?.postMessage(name); }

  // Record a change made here. With autosave on, the bound slot follows the current game.
  async changed(name) {
    const r = this.all[name];
    r.updatedAt = new Date().toISOString();
    r.device = deviceName();
    r.dirty = true;
    r.edit = (r.edit || 0) + 1;
    await this.save(name);
    if (name === "current" && r.autosave && r.boundSlot) await this.copyToSlot(r.boundSlot);
    else this.push();
  }

  async copyToSlot(slot) {
    this.all[slot].game = clone(this.current.game);
    await this.changed(slot);
  }

  // Analysis is a cache: stored here, uploaded along with the next real change.
  async cacheAnalysis() { await this.save("current"); }

  push() { return this.run(false); }
  sync() { return this.run(true); }

  async run(pull) {
    this.wantPull ||= pull;
    if (this.running) { this.again = true; return; }
    this.running = true;
    try {
      do {
        this.again = false;
        const p = this.wantPull;
        this.wantPull = false;
        await this.pass(p);
      } while (this.again);
      this.setStatus(this.conflicts.length ? "conflict" : NAMES.some((n) => this.all[n].dirty) ? "pending" : "synced");
    } catch (e) {
      this.wantPull = true; // something may have been missed; look at the server first next time
      this.setStatus(e.kind || "error", e.message);
    } finally { this.running = false; }
    // Asked again while this run was failing, or the server was away: try once more, now or later.
    clearTimeout(this.retry);
    if (this.again) this.run(false);
    else if (this.status === "offline") this.retry = setTimeout(() => { if (!document.hidden) this.sync(); }, RETRY);
  }

  async pass(pull) {
    if (pull) {
      const { body } = await request("GET", "/api/records");
      for (const n of NAMES) await this.compare(n, body[n]);
    }
    for (const n of NAMES) {
      const r = this.all[n];
      if (!r.dirty || r.conflict) continue;
      // Wait for the engine's reply. Uploading before it would make another device compute its own.
      if (r.game && engineToMove(r.game) && !this.engineFailed) continue;
      const { game, updatedAt, device, autosave, boundSlot, baseRev, edit } = r;
      const isCurrent = n === "current";
      const res = await request("PUT", "/api/records/" + n, {
        baseRev, game, updatedAt, device, autosave: isCurrent && autosave, boundSlot: isCurrent ? boundSlot : "",
      });
      if (res.status === 409) {
        await this.compare(n, res.body);
        if (this.all[n].dirty && !this.all[n].conflict) this.again = true;
        continue;
      }
      const now = this.all[n];
      now.baseRev = res.body.rev;
      if (now.edit === edit) now.dirty = false; else this.again = true;
      await this.save(n);
    }
  }

  // Decide what a server record means for the local one.
  async compare(name, server) {
    const r = this.all[name], had = r.conflict?.rev;
    if (server.rev === r.baseRev) return;
    if (server.rev < r.baseRev) {
      // The server's data was reset or restored from a backup: what is here counts as a local change.
      r.dirty = true;
      if (!server.game) { r.baseRev = server.rev; r.conflict = null; return this.save(name); }
    }
    if (same(r, server)) {
      Object.assign(r, { baseRev: server.rev, dirty: false, conflict: null });
      await this.save(name);
    } else if (!r.dirty) {
      await this.adopt(name, server);
    } else {
      r.conflict = server;
      await this.save(name);
      if (had !== server.rev) this.emit("conflict", name);
    }
  }

  async adopt(name, server) {
    const { game, updatedAt, device, autosave, boundSlot, rev } = clone(server);
    if (game) game.analysis = (game.analysis || []).map((e) => e ?? undefined);
    Object.assign(this.all[name], { game, updatedAt, device, autosave: !!autosave, boundSlot: boundSlot || "", baseRev: rev, dirty: false, conflict: null });
    await this.save(name);
    this.emit(name === "current" ? "adopt" : "change");
  }

  // Settle a conflict. The version not chosen becomes this device's one backup.
  async resolve(name, keepLocal) {
    const cur = this.current, slot = cur.boundSlot, bound = this.all[slot];
    // With autosave the bound slot diverged in the same way; one answer settles both.
    const twin = name === "current" && bound?.conflict &&
      signature(bound.game) === signature(cur.game) && signature(bound.conflict.game) === signature(cur.conflict.game);
    const r = this.all[name], server = r.conflict;
    await write("backup", clone({ game: keepLocal ? server.game : r.game, updatedAt: keepLocal ? server.updatedAt : r.updatedAt, device: keepLocal ? server.device : r.device }));
    for (const n of twin ? [name, slot] : [name]) {
      const rec = this.all[n];
      if (keepLocal) { rec.baseRev = rec.conflict.rev; rec.conflict = null; await this.save(n); }
      else await this.adopt(n, rec.conflict);
    }
    this.push();
  }

  backup() { return read("backup"); }

  setStatus(status, error = "") {
    this.status = status;
    this.error = error;
    this.emit("status");
  }
}

async function request(method, url, body) {
  const fail = (kind, msg) => Object.assign(new Error(msg), { kind });
  let res;
  try {
    // "manual": a login page at the proxy shows up as a redirect instead of a confusing network error.
    res = await fetch(url, {
      method, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body && JSON.stringify(body),
    });
  } catch { throw fail("offline", "The server cannot be reached"); }
  if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) throw fail("login", "The login has expired");
  if (res.status >= 502 && res.status <= 504 || res.status >= 520) throw fail("offline", "The server is not running");
  let data;
  try { data = await res.json(); } catch { throw fail("error", "Unexpected answer from the server"); }
  if (!res.ok && res.status !== 409) throw fail("error", data.error || "Server error " + res.status);
  return { status: res.status, body: data };
}
