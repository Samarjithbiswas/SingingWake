"""How loud is a typed word once it has settled? python tests/word.py WORD ..."""
import sys
from playwright.sync_api import sync_playwright
from common import *
srv, url = serve()
with sync_playwright() as p:
    b = browser(p)
    for w in sys.argv[1:]:
        pg = b.new_page(viewport={"width": 700, "height": 700}); pg.goto(url + "/index.html"); pg.locator("#name").fill(w); pg.locator("#nameForm button").click(); pg.evaluate("window.s0=WindTunnel.app.solver.steps")
        ok = run(pg, 60, "(WindTunnel.app.solver.steps-s0)*0.1/WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall>=80&&!!WindTunnel.app.last&&WindTunnel.app.last.settled")
        print(w, "settled" if ok else "not settled yet", pg.evaluate("(()=>{const l=WindTunnel.app.last;return l&&{st:l.st,clear:l.clear,level:l.level}})()"), flush=True); pg.close()
    b.close()
