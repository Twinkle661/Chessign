// The static demo (`chessign export`) has no server: nothing syncs, and everything stays in this browser.
export const DEMO = "demo" in document.documentElement.dataset;

// Requests to the server. Errors carry a kind: offline, login or error.
export async function request(method, url, body) {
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
