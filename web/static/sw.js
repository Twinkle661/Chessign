// The server, or `chessign export`, fills in the version and the file list (see internal/api).
const CACHE = "chessign-__VERSION__";
const FILES = __FILES__;
const BASE = new URL("./", location.href).pathname; // the app may live in a folder
const EXTRA = "chessign-extra"; // files of mounted skins, kept after first use

async function fetchOk(url) {
  const res = await fetch(url, { cache: "no-cache" });
  // An expired login at the proxy answers with a redirect to its login page. Never store that as an app file.
  if (!res.ok || res.redirected) throw new Error("Cannot cache " + url);
  return res;
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (url) => cache.put(url, await fetchOk(url))));
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("chessign-") && key !== CACHE && key !== EXTRA) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => { if (e.data === "activate") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (!url.pathname.startsWith(BASE)) return;
  const path = url.pathname.slice(BASE.length);
  // The demo lists its api/skins as a file; a server never lists anything under api/.
  if (!FILES.includes(path) && /^(api\/|mcp|reauth|healthz|sw\.js|cdn-cgi\/)/.test(path)) return;
  e.respondWith(answer(url.pathname));
});

async function answer(path) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(path);
  if (hit) return hit;
  if (!path.startsWith(BASE + "skins/")) return fetch(path);
  const extra = await caches.open(EXTRA);
  try {
    const res = await fetchOk(path);
    await extra.put(path, res.clone());
    return res;
  } catch (err) {
    return (await extra.match(path)) || Response.error();
  }
}
