"""Interface logic. python tests/logic.py [--software] [screenshot folder]"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from common import *
soft = "--software" in sys.argv; shots = Path([a for a in sys.argv[1:] if not a.startswith("--")][0]) if len([a for a in sys.argv[1:] if not a.startswith("--")]) else None
bad = []
def check(name, ok, extra=""): print("ok  " if ok else "FAIL", name, extra, flush=True); bad.append(name) if not ok else None
srv, url = serve(); page = url + "/index.html"
with sync_playwright() as p:
    if not soft: rest()
    b = browser(p, soft); ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True, permissions=["clipboard-read", "clipboard-write"]); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(page); s = pg.evaluate("new Promise(r=>{const f=()=>WindTunnel.app&&WindTunnel.app.solver.steps>0?r(performance.now()/1000):requestAnimationFrame(f);f()})"); print("first visit, browser just started: moving after %.2f s" % s)
    pg.reload(); s = pg.evaluate("new Promise(r=>{const f=()=>WindTunnel.app&&WindTunnel.app.solver.steps>0?r(performance.now()/1000):requestAnimationFrame(f);f()})"); check("moving picture within a second", s < 1 or soft, "%.2f s" % s)
    check("no sound before a click", pg.evaluate("WindTunnel.app.voice===null"))
    check("nothing wider than a phone", pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    check("name fits", pg.evaluate("""(()=>{const S=WindTunnel.shapes;return ['Samarjith','WWWWWWWWWWWW','i','Åse','你好','🙂'].every(t=>{const m=S.blank();S.word(m,t);const b=S.measure(m);return b.cells>20&&b.x1<S.ZONE.x1-1&&b.x0>=S.ZONE.x0})})()"""))
    check("links bring back the same shape", pg.evaluate("""(()=>{const S=WindTunnel.shapes;for(const k in S.PRESETS){const m=S.blank();S.PRESETS[k].make(m);const n=S.decode(S.encode(m));if(!n||n.some((v,i)=>v!==m[i]))return false}return true})()"""))
    check("broken links are refused", pg.evaluate("['','A','////','AAAA','_____w','lgGgARQU'+'A'.repeat(9),'x'.repeat(5000)].every(t=>WindTunnel.shapes.decode(t)===null)"))
    if shots: pg.wait_for_timeout(8000); pg.screenshot(path=str(shots / "phone.png"))
    # draw with the pointer
    pg.locator("#clear").click(); check("clear", pg.evaluate("WindTunnel.app.state.mask.every(v=>!v)")); pg.evaluate("scrollTo(0,0)"); r = pg.locator("#view").bounding_box()
    pg.mouse.move(r["x"] + r["width"] * .3, r["y"] + r["height"] * .35); pg.mouse.down(); pg.mouse.move(r["x"] + r["width"] * .3, r["y"] + r["height"] * .6, steps=8); pg.mouse.up(); pg.wait_for_timeout(300)
    m = pg.evaluate("WindTunnel.shapes.measure(WindTunnel.app.state.mask)"); check("drawing", 60 < m["tall"] < 110, m)
    pg.locator("#erase").click(); pg.evaluate("scrollTo(0,0)"); pg.mouse.move(r["x"] + r["width"] * .27, r["y"] + r["height"] * .47); pg.mouse.down(); pg.mouse.move(r["x"] + r["width"] * .33, r["y"] + r["height"] * .47, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
    check("erasing splits it", pg.evaluate("WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall") < m["tall"] * .7)
    pg.locator("#share").click(); pg.wait_for_timeout(300); said = pg.locator("#said").inner_text(); link = pg.evaluate("WindTunnel.app.link()"); check("share link", "ink" in said and len(link) < 2000, f"{len(link)} characters")
    other = ctx.new_page(); other.goto(link); other.wait_for_function("WindTunnel.app"); check("shared shape opens", other.evaluate("m=>WindTunnel.app.state.mask.every((v,i)=>v===m[i])", pg.evaluate("Array.from(WindTunnel.app.state.mask)"))); other.close()
    pg.locator("#name").fill("Ada"); pg.locator("#nameForm button").click(); pg.locator("#details summary").click(); pg.locator("#grid").click(); pg.locator("#fields button[data-f=speed]").click(); pg.wait_for_timeout(6000)
    if shots: pg.locator("#tunnel").screenshot(path=str(shots / "grid.png")); pg.locator("#grid").click(); pg.locator("#fields button[data-f=pressure]").click(); pg.wait_for_timeout(500); pg.locator("#tunnel").screenshot(path=str(shots / "pressure.png"))
    pg.evaluate("WindTunnel.app.state.size=2000;WindTunnel.app.state.wind=1;WindTunnel.app.usePreset('wire');WindTunnel.app.state.size=2000"); 
    if not soft: pg.wait_for_timeout(5000); check("too low to hear is said", "too low" in pg.locator("#hint").inner_text())
    a = pg.evaluate("WindTunnel.app.elapsed"); pg.evaluate("WindTunnel.app.state.wind=60"); pg.wait_for_timeout(300); check("time never runs backwards", pg.evaluate("WindTunnel.app.elapsed") >= a)
    pg.evaluate("WindTunnel.app.soundOn()"); pg.wait_for_timeout(500); check("sound starts on request", pg.evaluate("WindTunnel.app.voice.ctx.state") == "running")
    # start states, held sound, preset links
    n = pg.evaluate("(async()=>{const a=WindTunnel.app,t=performance.now(),ok=await a.usePreset('bar');return {ok,ms:performance.now()-t,tone:a.last&&a.last.tone,settled:a.last&&a.last.settled}})()"); check("a preset is settled and sounding at once", n["ok"] and n["tone"] and n["settled"] and n["ms"] < (2000 if soft else 400), n)
    pg.locator("#name").fill("Bob"); pg.locator("#nameForm button").click(); pg.wait_for_timeout(500); check("the old sound is held while a new shape settles, and it says so", pg.evaluate("!!WindTunnel.app.held&&!WindTunnel.app.last") and "settling" in pg.locator("#noteHz").inner_text(), pg.locator("#noteHz").inner_text())
    pg.locator("#clear").click(); pg.wait_for_timeout(400); check("nothing is held for an empty tunnel", pg.evaluate("!WindTunnel.app.held&&!WindTunnel.app.last"))
    pg.goto("about:blank"); pg.goto(page + "#v=1&p=wire&t=short&d=6&w=9&r=150&f=pressure"); pg.wait_for_timeout(2500); s = pg.evaluate("(()=>{const s=WindTunnel.app.state;return [s.preset,s.tail,s.size,s.wind,s.field]})()"); check("link to a preset", s == ["wire", "short", 6, 9, "pressure"], s)
    pg.goto("about:blank"); pg.goto(page + "#v=1&p=constructor&t=__proto__&s=%3Cimg%3E&d=1e9&w=-4"); pg.wait_for_function("WindTunnel.app"); check("odd link falls back to the wire", pg.evaluate("WindTunnel.app.state.preset") == "wire")
    wide = b.new_page(viewport={"width": 1366, "height": 768}); wide.goto(page); wide.wait_for_function("WindTunnel.app"); q = lambda i: wide.locator(i).bounding_box()
    check("picture, force, note and button fit one laptop screen", all(q(i)["y"] >= 0 and q(i)["y"] + q(i)["height"] <= 768 for i in ("#stage", "#force", "#noteName", "#sound")) and q("#sound")["x"] > q("#stage")["x"] + q("#stage")["width"]); wide.close()
    # fallback and integer textures
    pg.goto("about:blank"); pg.goto(page + "?nowebgl"); check("message without WebGL 2", "WebGL 2" in pg.locator("#problem").inner_text() and not pg.locator("#app").is_visible())
    pg.goto(page + "?integer"); pg.wait_for_timeout(1000 if soft else 12000); r = pg.evaluate("({p:WindTunnel.app.solver.storage,st:WindTunnel.app.last&&WindTunnel.app.last.st,level:WindTunnel.app.last&&WindTunnel.app.last.level})"); check("integer texture path gives the same tone", r["p"] == "integer textures" and (soft or abs(r["st"] - .1892) < .002), r)
    pg.goto("file:///" + str(ROOT / "index.html").replace("\\", "/")); pg.wait_for_function("WindTunnel.app&&WindTunnel.app.solver.steps>0"); check("opens straight from the disc", True)
    check("no page errors", not errs, errs); b.close()
sys.exit(1 if bad else 0)
