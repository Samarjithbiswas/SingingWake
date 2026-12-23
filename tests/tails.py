"""Follow each tail behind the wire until the flow settles. python tests/tails.py [Re] [seconds each]"""
import sys
from playwright.sync_api import sync_playwright
from common import *
re_, secs = int(sys.argv[1]) if len(sys.argv) > 1 else 150, int(sys.argv[2]) if len(sys.argv) > 2 else 45
srv, url = serve()
with sync_playwright() as p:
    rest(); b = browser(p); pg = b.new_page(viewport={"width": 700, "height": 900}); pg.goto(url + "/index.html")
    pg.evaluate("r=>document.querySelector(`#reynolds button[data-r='${r}']`).click()", str(re_)); pg.wait_for_timeout(15000)
    for k in ("none", "short", "long", "fairing"):
        pg.evaluate("k=>{WindTunnel.app.state.paused=false;WindTunnel.app.useTail(k)}", k); row = []
        for i in range(secs // 5):
            pg.wait_for_timeout(5000); r = pg.evaluate("(()=>{const l=WindTunnel.app.last;return l&&[+l.st.toFixed(3),+l.level.toFixed(3),l.settled]})()"); row.append(r)
            if r and r[2]: break
        print(re_, k, row, flush=True); pg.evaluate("WindTunnel.app.state.paused=true"); rest(8)
    print(pg.locator("#compare").inner_text()); b.close()
