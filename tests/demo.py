"""Checks of the static demo, served from a folder of a plain file server.

    go build -o /tmp/chessign . && python3 tests/demo.py /tmp/chessign
"""
import functools, http.server, os, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

root = tempfile.mkdtemp()
subprocess.run([sys.argv[1], "export", root + "/Chessign", "https://example.com/Chessign"], check=True)
asked = []


class Files(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): asked.append((self.command, self.path))


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Files, directory=root))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://localhost:{server.server_port}/Chessign/"


def check(name, ok):
    print(("ok    " if ok else "FAIL  ") + name, flush=True)
    if not ok: raise SystemExit(1)


def wait(fn, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        if fn(): return True
        time.sleep(.1)
    return False


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME"), args=["--no-sandbox"])
    ctx = b.new_context()
    page, errors = ctx.new_page(), []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("response", lambda r: r.status >= 400 and errors.append(f"{r.status} {r.url}"))
    page.goto(URL); page.wait_for_selector("body:not([hidden])")
    turn = lambda: page.inner_text("#turn")
    check("it opens and is marked as a demo", wait(lambda: turn() == "Your move") and page.inner_text("#status") == "Demo")
    page.check("#details") # the move list is drawn only with details on
    page.click("#board [data-sq=e2]"); page.click("#board [data-sq=e4]")
    check("Stockfish answers", wait(lambda: turn() == "Your move" and page.locator("#moves .mv").count() == 2))
    page.click("#status")
    check("the label explains itself", "gone once you close this tab" in page.inner_text("dialog"))
    page.click("dialog .primary")
    for skin in ("Swiss", "Suprematism", "Neumorphism", "Glassmorphism"):
        page.click("#settings"); page.locator("dialog .choice label", has_text=skin).click()
        check(skin + " loads", wait(lambda: page.evaluate("document.documentElement.dataset.skin") == skin.lower(), 5))
        page.keyboard.press("Escape")
    page.click("#settings"); page.locator("dialog button", has_text="Custom").click()
    page.fill("dialog.sheet input[type=text]", "#FF5A7A"); page.keyboard.press("Tab"); page.keyboard.press("Escape")
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    check("the service worker covers only its folder", page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.scope)") == URL)
    check("no errors", not errors or print(errors))
    ctx.set_offline(True); server.shutdown()
    page.reload(); page.wait_for_selector("body:not([hidden])")
    check("game, skin and colour survive an offline reload", wait(lambda: page.locator("#moves .mv").count() == 2, 5)
          and page.evaluate("document.documentElement.style.getPropertyValue('--ink')") == "#FF5A7A")
    page.click("#board [data-sq=d2]"); page.click("#board [data-sq=d3]")
    check("Stockfish answers offline", wait(lambda: page.locator("#moves .mv").count() == 4))
    check("nothing is stored for good", page.evaluate("indexedDB.databases().then(d => d.length + localStorage.length)") == 0)
    page.close(); page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL); page.wait_for_selector("body:not([hidden])")
    check("a new tab starts afresh, offline too", wait(lambda: turn() == "Your move", 30) and page.locator("#moves .mv").count() == 0
          and page.evaluate("sessionStorage.getItem('chessign.skin')") is None and page.evaluate("!!document.documentElement.dataset.skin"))
    check("no errors in the new tab", not [e for e in errors if "ERR_" not in e] or print(errors))
    outside = [a for a in asked if a[0] != "GET" or not a[1].startswith("/Chessign/")]
    check("nothing is asked for outside its folder", not outside or print(outside))
    b.close()
