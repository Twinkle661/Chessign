// This device's own data. Records live in IndexedDB; small display settings in localStorage.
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

export const read = (key) => tx("readonly", (s) => s.get(key));
export const write = (key, value) => tx("readwrite", (s) => s.put(value, key));

export function setting(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem("chessign." + key));
    localStorage.setItem("chessign." + key, JSON.stringify(value));
  } catch { return null; }
}

export function deviceName() {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const guess = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? "iPad"
    : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
  return setting("device") || guess;
}
