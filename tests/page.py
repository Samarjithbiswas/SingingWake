"""Run every preset and every tail on the real page and print what it reports."""
import sys
from playwright.sync_api import sync_playwright
from common import *
from pathlib import Path
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
Q = "(()=>{const a=WindTunnel.app,l=a.last;return {steps:a.solver.steps,st:l&&+l.st.toFixed(4),hz:l&&+l.hz.toFixed(1),clear:l&&+l.clear.toFixed(3),level:l&&+l.level.toFixed(4),have:l&&l.have,tone:l&&l.tone,name:document.getElementById('noteName').textContent+' '+document.getElementById('noteHz').textContent}})()"
srv, url = serve()
with sync_playwright() as p:
    rest(); b = browser(p); pg = b.new_page(viewport={"width": 1100, "height": 900}); pg.on("pageerror", lambda e: print("PAGE ERROR", e))
    for kind, keys in (("usePreset", ["wire", "bar", "plate", "wing", "car", "comb", "letterA"]), ("useTail", ["none", "short", "long", "fairing"])):
        pg.goto(url + "/index.html")
        for k in keys:
            rest(3); pg.evaluate("([f,k])=>{WindTunnel.app.state.paused=false;WindTunnel.app[f](k)}", [kind, k]); first = None
            for i in range(60):
                pg.wait_for_timeout(500); r = pg.evaluate(Q)
                if r["tone"] and first is None: first = (i + 1) / 2
                if r["have"] == 50: break
            print(k, "first tone after", first, "s", r, flush=True)
            if out: pg.locator("#stage").screenshot(path=str(out / f"p_{k}.png"))
            pg.evaluate("WindTunnel.app.state.paused=true")
    print(pg.locator("#compare").inner_text()); b.close()
