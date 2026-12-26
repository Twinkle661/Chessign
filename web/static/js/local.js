// This device's own data. Records live in IndexedDB; small display settings in localStorage.
// The demo keeps both in sessionStorage: they survive a reload and go when the tab is closed.
import { DEMO } from "./server.js";

let db;

function open() {
  return db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("chessign", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, work) {
  const t = (await open()).transaction("kv", mode), out = work(t.objectStore("kv"));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(out.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

const RECORD = "chessign.record."; // apart from the settings, which share the demo's storage
export const read = async (key) => DEMO ? JSON.parse(sessionStorage.getItem(RECORD + key)) ?? undefined : tx("readonly", (s) => s.get(key));
export const write = async (key, value) => DEMO ? sessionStorage.setItem(RECORD + key, JSON.stringify(value)) : tx("readwrite", (s) => s.put(value, key));

export function setting(key, value) {
  try {
    const store = DEMO ? sessionStorage : localStorage;
    if (value === undefined) return JSON.parse(store.getItem("chessign." + key));
    store.setItem("chessign." + key, JSON.stringify(value));
  } catch { return null; }
}

export function deviceName() {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const guess = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? "iPad"
    : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
  return setting("device") || guess;
}
