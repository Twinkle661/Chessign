"""End-to-end checks in real browser contexts, each standing in for one device.

    go build -o /tmp/chessign . && python3 tests/e2e.py /tmp/chessign

Needs Playwright for Python. CHROME can name a browser binary; STOCKFISH_PATH is passed on to the server.
"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

PORT = "8099"
URL = "http://localhost:" + PORT
data = tempfile.mkdtemp()
server = None


def start():
    global server
    server = subprocess.Popen([sys.argv[1]], env={**os.environ, "PORT": PORT, "DATA_DIR": data}, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            return urllib.request.urlopen(URL + "/healthz").read()
        except OSError:
            time.sleep(0.1)
    raise SystemExit("server did not start")


def stop():
    server.terminate()
    server.wait()


def records():
    return json.load(urllib.request.urlopen(URL + "/api/records"))


def check(name, ok):
    print(("ok    " if ok else "FAIL  ") + name, flush=True)
    if not ok:
        raise SystemExit(1)


def wait(fn, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        if fn():
            return True
        time.sleep(0.1)
    return False


class Device:
    def __init__(self, browser, name, **ctx):
        self.ctx = browser.new_context(**ctx)
        self.page = self.ctx.new_page()
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.add_init_script(f"localStorage.setItem('chessign.device', JSON.stringify('{name}'))")
        self.page.goto(URL)
        self.page.wait_for_selector("body:not([hidden])")

    def text(self, sel): return self.page.inner_text(sel)
    def click(self, sel): self.page.click(sel)
    def tap(self, *sqs):
        for s in sqs: self.page.click(f"#board [data-sq={s}]")
    # The page's own security policy rules out wait_for_function, so these poll.
    def until(self, sel, want):
        if not wait(lambda: self.text(sel).startswith(want)):
            raise SystemExit(f"{sel} is {self.text(sel)!r}, wanted {want!r}; errors: {self.errors}")
    def my_move(self): self.until("#turn", "Your move")
    def status(self, want): self.until("#status", want)
    def move(self, a, b): self.tap(a, b); self.my_move()
    def has(self, sq): return self.page.locator(f"#board [data-sq={sq}] .piece").count() == 1
    def button(self, name): self.page.click(f"dialog button:has-text(\"{name}\")")
    def new_game(self, opponent=None, side=None):
        self.click("#new")
        for v in (opponent, side):
            if v: self.page.click(f"dialog .choice label:has-text('{v}')")
        self.page.click("dialog .buttons .primary")
    def local(self, name):
        return self.page.evaluate("""n => new Promise(r => { const q = indexedDB.open('chessign', 1);
          q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get(n); g.onsuccess = () => { q.result.close(); r(g.result); }; }; })""", name)


def run(p):
    b = p.chromium.launch(executable_path=os.environ.get("CHROME"), args=["--no-sandbox"])
    a = Device(b, "A", permissions=["clipboard-read", "clipboard-write"])
    a.my_move()

    # play, upload only after the reply
    a.move("e2", "e4")
    a.status("Synced")
    rec = records()["current"]
    check("move and reply are uploaded together", rec["rev"] == 1 and len(rec["game"]["moves"]) == 2 and rec["device"] == "A")

    # drag
    box = lambda s: a.page.locator(f"#board [data-sq={s}]").bounding_box()
    f, t = box("d2"), box("d3")
    a.page.mouse.move(f["x"] + 20, f["y"] + 20); a.page.mouse.down()
    a.page.mouse.move(t["x"] + 20, t["y"] + 25, steps=5); a.page.mouse.up()
    a.my_move()
    check("dragging plays a move", a.has("d3") and not a.has("d2"))

    # ratings and copy
    a.page.check("#details")
    check("moves get rated at full depth", wait(lambda: a.page.locator("#moves .dot[class*=' ']:not([class='dot '])").count() >= 3, 90))
    a.click("#copy")
    check("copy reports success", wait(lambda: a.text("#toast") == "Copied", 5))
    text = a.page.evaluate("navigator.clipboard.readText()")
    check("summary has FEN and engine lines", "FEN:" in text and "Engine line 3:" in text and "level 5" in text)

    # undo, history, continue from here
    a.click("#undo"); a.my_move()
    check("undo takes back a full round", len(a.local("current")["game"]["moves"]) == 2)
    a.move("d2", "d4")
    for _ in range(4): a.click("#prev")
    check("browsing does not change the game", a.text("#turn") == "Move 0 of 4" and len(a.local("current")["game"]["moves"]) == 4)
    a.page.keyboard.press("ArrowRight"); a.page.keyboard.press("ArrowRight")
    a.click("#undo"); a.button("Continue"); a.my_move()
    check("continue from here cuts the rest", len(a.local("current")["game"]["moves"]) == 2)
    a.status("Synced")

    # second device takes over, then both change
    c = Device(b, "B")
    c.status("Synced"); c.my_move()
    check("a new device adopts the game", c.has("e4") and c.local("current")["game"]["id"] == a.local("current")["game"]["id"])
    a.page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    a.ctx.set_offline(True)
    a.move("g1", "f3"); a.status("Offline")
    c.move("b1", "c3"); c.status("Synced")
    a.page.reload(); a.page.wait_for_selector("body:not([hidden])"); a.my_move()
    check("offline reload keeps the game", a.has("f3"))
    a.move("f1", "e2")
    check("engine plays offline", len(a.local("current")["game"]["moves"]) == 6)
    a.ctx.set_offline(False)
    a.page.wait_for_selector("dialog[open] .versions")
    dlg = a.text("dialog")
    check("conflict shows both versions", "Nf3" in dlg and "Nc3" in dlg and "The same through" in dlg)
    a.page.screenshot(path="/tmp/conflict.png")
    a.button("Decide later"); a.status("Choose a version")
    a.move("e1", "g1")
    check("play goes on while undecided", a.has("f1") and records()["current"]["game"]["moves"][2] == "b1c3")
    a.click("#status"); a.button("Keep this device's"); a.status("Synced")
    check("keeping local overwrites the server", records()["current"]["game"]["moves"][2] == "g1f3")
    check("the other version is backed up", a.local("backup")["game"]["moves"][2] == "b1c3")
    c.page.evaluate("dispatchEvent(new Event('online'))")
    check("the other device follows without a question", wait(lambda: c.has("f3")) and c.page.locator("dialog[open]").count() == 0)

    # conflict, server side kept, with autosave on both
    a.click("#saves"); a.page.click("dialog .switch"); wait(lambda: records()["current"]["autosave"] and records()["1"]["game"])
    c.page.evaluate("dispatchEvent(new Event('online'))"); wait(lambda: c.local("current")["autosave"])
    check("autosave setting travels with the game", c.local("current")["autosave"] and records()["1"]["game"] is not None)
    a.ctx.set_offline(True)
    a.move("a2", "a3"); c.move("h2", "h3"); wait(lambda: records()["1"]["game"]["moves"][-2:-1] == ["h2h3"]); c.status("Synced")
    check("autosave writes the slot", records()["1"]["game"]["moves"] == records()["current"]["game"]["moves"])
    a.ctx.set_offline(False)
    a.button("Keep the server's"); a.status("Synced")
    check("one answer settles current game and slot", a.has("h3") and a.has("a2") and a.page.locator("dialog[open]").count() == 0)

    # lost response: the server has the write, the device does not know
    n = {"left": 1}
    def lose(route):
        if n["left"] and route.request.method == "PUT":
            n["left"] = 0
            route.fetch(); route.abort()
        else: route.continue_()
    c.page.evaluate("dispatchEvent(new Event('online'))"); c.status("Synced"); 
    c.ctx.route("**/api/records/*", lose)
    c.move("a2", "a4"); wait(lambda: n["left"] == 0)
    c.page.evaluate("dispatchEvent(new Event('online'))"); c.status("Synced")
    check("a lost response causes no question", c.page.locator("dialog[open]").count() == 0)
    c.ctx.unroute("**/api/records/*")

    # expired login
    c.ctx.route("**/api/records*", lambda r: r.fulfill(status=302, headers={"Location": "https://login.example/"}))
    c.ctx.route("**/api/records/*", lambda r: r.fulfill(status=302, headers={"Location": "https://login.example/"}))
    c.move("b2", "b3"); c.status("Sign in again")
    c.ctx.unroute("**/api/records*"); c.ctx.unroute("**/api/records/*")
    c.click("#status"); c.status("Synced")
    check("after signing in again, waiting moves upload", "b2b3" in records()["current"]["game"]["moves"])

    # saves
    a.page.evaluate("dispatchEvent(new Event('online'))"); a.status("Synced")
    a.click("#saves"); a.page.click("dialog .switch")
    wait(lambda: not a.local("current")["autosave"])
    a.new_game("None"); a.until("#turn", "White to move")
    check("new game leaves the slot alone", len(a.local("1")["game"]["moves"]) > 4 and a.local("current")["boundSlot"] == "")

    # promotion and mate on the study board
    line = ["a2a4", "b7b5", "a4b5", "a7a6", "b5a6", "c8b7", "a6b7", "h7h6"]
    for m in line: a.tap(m[:2], m[2:])
    a.tap("b7", "a8")
    a.page.click("dialog button[aria-label=Knight]")
    wait(lambda: "b7a8n" in a.local("current")["game"]["moves"])
    check("promotion offers a choice", a.local("current")["game"]["moves"][-1] == "b7a8n")
    a.new_game("None")
    for m in ["f2f3", "e7e5", "g2g4", "d8h4"]: a.tap(m[:2], m[2:])
    check("mate ends the game", wait(lambda: a.text("#turn") == "Checkmate, 0-1", 5))
    a.click("#undo")
    check("undo works after mate", wait(lambda: a.local("current")["game"]["result"] == "*", 5))

    # slots: manual save, load
    a.click("#saves"); a.page.locator("dialog .slot").nth(1).locator("button", has_text="Save").click()
    wait(lambda: a.local("2") and a.local("2")["game"])
    a.click("#saves"); a.page.locator("dialog .slot").nth(0).locator("button", has_text="Load").click()
    check("loading a slot", wait(lambda: a.local("current")["game"]["id"] == a.local("1")["game"]["id"], 5))
    a.my_move()

    # play Black: the engine opens
    a.new_game("Stockfish", "Black"); a.my_move()
    check("the engine opens when you play Black", len(a.local("current")["game"]["moves"]) == 1)
    a.status("Synced")

    # restart keeps data
    stop(); start()
    check("data survives a restart", len(records()["current"]["game"]["moves"]) == 1)

    # shared engine
    a.click("#settings"); a.page.click("dialog .switch"); a.button("Done")
    a.my_move(); a.move("g8", "f6")
    check("one shared engine still plays", len(a.local("current")["game"]["moves"]) == 3)
    check("...and still analyses", wait(lambda: any(e and e.get("depth", 0) >= 18 for e in a.local("current")["game"]["analysis"]), 60))
    check("no script errors", not a.errors and not c.errors or print(a.errors, c.errors))
    b.close()


start()
try:
    with sync_playwright() as p:
        run(p)
finally:
    stop()
