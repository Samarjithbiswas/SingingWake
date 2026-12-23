"""Does a preset sound at once, and does the live flow carry on from the stored one? python tests/starts.py [seconds] [name ...]"""
import sys
from playwright.sync_api import sync_playwright
from common import *
secs = int(sys.argv[1]) if len(sys.argv) > 1 else 15
keys = sys.argv[2:] or ["wire", "bar", "plate", "wing", "car", "comb", "letterA", "wire-short", "wire-long", "wire-fairing"]
L = "(()=>{const l=WindTunnel.app.last;if(!l)return null;let p=0;for(const v of l.sig)p=Math.max(p,Math.abs(v));return {st:+l.st.toFixed(4),level:+l.level.toFixed(4),crest:+(p/l.level).toFixed(2),settled:l.settled}})()"
srv, url = serve()
with sync_playwright() as p:
    b = browser(p); pg = b.new_page(viewport={"width": 900, "height": 800}); pg.on("pageerror", lambda e: print("PAGE ERROR", e)); pg.goto(url + "/index.html"); pg.wait_for_timeout(4000)
    pg.evaluate("WindTunnel.app.soundOn()")
    for k in keys:
        rest(20); pg.evaluate("WindTunnel.app.state.paused=false")
        ms = pg.evaluate("async k=>{const a=WindTunnel.app,[n,t]=k.split('-');if(t&&a.state.preset!=='wire')await a.usePreset('wire');const t0=performance.now();const ok=await (t?a.useTail(t):a.usePreset(n));return ok?performance.now()-t0:null}", k)
        s0 = pg.evaluate("WindTunnel.app.solver.steps"); r = [pg.evaluate(L)]; 
        for _ in range(3): pg.wait_for_timeout(secs * 1000 / 3); r.append(pg.evaluate(L))
        units = pg.evaluate("s=>(WindTunnel.app.solver.steps-s)*0.1/WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall", s0)
        print(f"{k}: sounding after {ms and round(ms)} ms, then over {units:.0f} live units:", *r, flush=True); pg.evaluate("WindTunnel.app.state.paused=true")
    b.close()
