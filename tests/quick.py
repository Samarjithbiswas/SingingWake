"""One cylinder run. Example: python tests/quick.py '{"W":512,"H":256,"D":26,"Re":150}' 150"""
import json, sys
from playwright.sync_api import sync_playwright
from common import *

def cylinder(pg, case, units, window=60, log=print):
    """Run `units` of size/wind time, resting between bursts."""
    pg.evaluate("o=>setup(o)", case)
    total = int(units * case["D"] / case.get("U", 0.1)); done = 0; busy = 0; work = 0
    while done < total:
        r = pg.evaluate("([n,ms])=>advance(n,ms)", [total - done, 1500]); done = r["total"]; busy += r["seconds"]; work += r["seconds"]
        if r["bad"]: return {"failed": "the solution blew up", "steps": done}
        if busy > 18: rest(20); busy = 0
    out = pg.evaluate("w=>result(w)", window); out["gpuSeconds"] = round(work, 1); return out

if __name__ == "__main__":
    srv, url = serve()
    with sync_playwright() as p:
        rest(); b = browser(p, "--software" in sys.argv); pg = b.new_page(); pg.on("pageerror", lambda e: print("PAGE", e))
        pg.goto(url + "/tests/bench.html"); print(pg.evaluate("gpu"), temperature(), "C")
        print(json.dumps(cylinder(pg, json.loads(sys.argv[1]), float(sys.argv[2])), indent=1)); b.close()
