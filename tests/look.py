"""Open the page, wait, and save a screenshot. python tests/look.py OUT.png [seconds] [width] [height] [query] [javascript] [window]"""
import sys
from playwright.sync_api import sync_playwright
from common import *
a = sys.argv + [None] * 8
srv, url = serve()
with sync_playwright() as p:
    rest(); b = browser(p); pg = b.new_page(viewport={"width": int(a[3] or 1200), "height": int(a[4] or 1500)})
    pg.on("pageerror", lambda e: print("PAGE ERROR", e)); pg.on("console", lambda m: print("console", m.type, m.text) if m.type in ("error", "warning") else None)
    pg.goto(url + "/index.html" + (a[5] or ""))
    if a[6]: pg.evaluate(a[6])
    pg.wait_for_timeout(float(a[2] or 10) * 1000); pg.screenshot(path=a[1], full_page=a[7] != 'window')
    if pg.evaluate("!!WindTunnel.app"): print(pg.evaluate("({rate:WindTunnel.app.rate,steps:WindTunnel.app.solver.steps,pending:WindTunnel.app.solver.pending.length,st:WindTunnel.app.last&&WindTunnel.app.last.st,hz:WindTunnel.app.last&&WindTunnel.app.last.hz,clear:WindTunnel.app.last&&WindTunnel.app.last.clear,level:WindTunnel.app.last&&WindTunnel.app.last.level,have:WindTunnel.app.last&&WindTunnel.app.last.have})"))
    b.close()
