"""Solve each preset until it has settled and store the flow in starts/. python tests/make_starts.py [name ...]"""
import json, sys
from playwright.sync_api import sync_playwright
from common import *
UNITS = {"wire-long": 260, "wire-fairing": 260, "wire-short": 160}      # size/wind times to run; a dying wake needs longer
keys = sys.argv[1:] or ["wire", "bar", "plate", "wing", "car", "comb", "letterA", "wire-short", "wire-long", "wire-fairing"]
srv, url = serve()
with sync_playwright() as p:
    b = browser(p)
    for k in keys:
        rest(); pg = b.new_page(viewport={"width": 700, "height": 700}); pg.on("pageerror", lambda e: print("PAGE ERROR", e)); pg.goto(url + "/index.html")
        pg.evaluate("k=>{WindTunnel.start.load=async()=>null; const [a,t]=k.split('-'); WindTunnel.app.usePreset(a); if(t) WindTunnel.app.useTail(t); window.s0=WindTunnel.app.solver.steps}", k)
        ok = run(pg, 400, f"(WindTunnel.app.solver.steps-s0)*0.1/{'20' if k.startswith('wire') else 'WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall'}>={UNITS.get(k, 130)}&&!!WindTunnel.app.last&&WindTunnel.app.last.settled")
        s = pg.evaluate("(async()=>{const a=WindTunnel.app;for(let i=0;i<30;i++)a.solver.poll(true);const s=await a.capture();return {...s,st:a.last.st,level:a.last.level,settled:a.last.settled}})()")
        f = ROOT / "starts" / f"{k}.js"; f.write_text(f"/* Solved by tests/make_starts.py. Strouhal {s['st']:.4f}, level {s['level']:.4f}. */\nHTF.addStart({json.dumps(k)}, {json.dumps({'mask': s['mask'], 'data': s['data']})});\n", newline="\n")
        print(k, "reached the end" if ok else "NOT SETTLED", round(s["st"], 4), round(s["level"], 4), s["settled"], f.stat().st_size // 1000, "kB", flush=True); pg.close()
    b.close()
