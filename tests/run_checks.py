"""Wire, bar and mass checks. Prints a table and writes tests/results.json. About 50 minutes on a laptop's built-in graphics.

Published values
  Strouhal number: Williamson 1988, doi 10.1063/1.866978, St = -3.3265/Re + 0.1816 + 0.00016 Re, for Re 49 to 178.
  Mean drag at Re 100: 1.32 to 1.38 across the computations tabulated in arXiv 2510.18334 and arXiv 2309.08882.
  Square bar at Re 150: Sohankar, Norberg and Davidson 1999, doi 10.1063/1.869879, Table I case 1 (two-dimensional):
  St 0.165, mean drag 1.44, rms lift 0.23, in a tunnel 18 bars tall with the inlet 8.5 bars upstream.

python tests/run_checks.py [name ...] runs only those rows and updates them in results.json.
"""
import json, sys
from playwright.sync_api import sync_playwright
from common import *
from quick import cylinder

williamson = lambda re: -3.3265 / re + 0.1816 + 1.6e-4 * re
def wide(D, re, smooth=True): return dict(W=40 * D, H=32 * D, D=D, cx=15 * D, Re=re, smooth=smooth)      # blockage 1/32
def page(re, **k): return dict(W=576, H=320, D=20, cx=150, Re=re, **k)                                     # exactly the page's tunnel, blockage 1/16
def bar(D): return dict(W=25 * D, H=18 * D, D=D, cx=9 * D, Re=150, shape="square")                         # the published tunnel, blockage 1/18
CASES = {}
for r in (60, 100, 150): CASES[f"wide16-{r}"] = wide(16, r)
for r in (60, 100, 150, 250): CASES[f"page-{r}"] = page(r, smooth=True)
CASES |= {"page-steps-100": page(100), "page-steps-150": page(150), "bar16": bar(16), "bar32": bar(32), "bar-page": page(150, shape="square")}
for r in (100, 150, 60): CASES[f"wide32-{r}"] = wide(32, r)

srv, url = serve(); names = sys.argv[1:] or list(CASES); FILE = ROOT / "tests" / "results.json"
saved = json.loads(FILE.read_text()) if FILE.exists() and sys.argv[1:] else {}; rows = saved.get("rows", {})
with sync_playwright() as p:
    rest(); b = browser(p); pg = b.new_page(); pg.goto(url + "/tests/bench.html"); chip = pg.evaluate("gpu"); print(chip)
    mass = {"plain walls": pg.evaluate("massTest(20032)"), "smooth walls": pg.evaluate("massTest(20032,true)")}; print("mass", mass, flush=True)
    for name in names:
        case = CASES[name]; rest(20); pg.goto(url + "/tests/bench.html"); r = cylinder(pg, case, 240 if case["Re"] == 60 else 160, 50)
        if "failed" in r: print(name, case, r); continue
        st = 0.165 if case.get("shape") else williamson(case["Re"]) if case["Re"] <= 178 else None
        rows[name] = {**case, **r, "St_published": st, "St_error_percent": 100 * (r["St"] / st - 1) if st else None}
        print(f"{name:14} D={case['D']} Re={case['Re']:3} St={r['St']:.4f} (zero crossings {r['StZero']:.4f}) published {st and round(st, 4)} {'' if not st else '%+.1f %%' % rows[name]['St_error_percent']} Cd={r['Cd']:.3f} Cl amp={r['ClAmp']:.3f} rms={r['ClRms']:.3f} level={r['waveRms']:.4f} density drift={r['densityDrift']:.1e} {r['gpuSeconds']} s", flush=True)
        json.dump({"chip": chip, "mass": mass, "rows": rows}, open(FILE, "w"), indent=1)
    b.close()
