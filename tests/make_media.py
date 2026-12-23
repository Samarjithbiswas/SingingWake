"""Make the README picture and the demo from the running program. Needs pillow, numpy, imageio-ffmpeg.

python tests/make_media.py picture | demo [word]
The word in the demo is solved and settled first, then taken up from its stored state as the presets are.
"""
import base64, io, sys
from PIL import Image
from playwright.sync_api import sync_playwright
from common import *
M = ROOT / "media"; M.mkdir(exist_ok=True); srv, url = serve(); job = sys.argv[1]; word = sys.argv[2] if len(sys.argv) > 2 else "Hi"
with sync_playwright() as p:
    rest(); b = browser(p); pg = b.new_page(viewport={"width": 760 if job == "picture" else 1366, "height": 768}); pg.on("pageerror", lambda e: print("PAGE ERROR", e)); pg.goto(url + "/index.html"); pg.wait_for_timeout(5000)
    if job == "picture":     # exactly one beat, at even steps, so that it loops
        pg.evaluate("WindTunnel.app.state.paused=true"); pg.wait_for_timeout(400); per = pg.evaluate("200/WindTunnel.app.last.st"); n = 20; frames = []; done = 0
        for i in range(n):
            frames.append(Image.open(io.BytesIO(pg.locator("#tunnel").screenshot())).convert("RGB")); want = round((i + 1) * per / n / 4) * 4
            pg.evaluate("k=>{WindTunnel.app.solver.step(k);WindTunnel.app.solver.flush();WindTunnel.app.skip(k)}", want - done); done = want; pg.wait_for_timeout(150)
        pal = frames[0].quantize(256, dither=Image.Dither.NONE); frames = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
        frames[0].save(M / "wire.gif", save_all=True, append_images=frames[1:], duration=70, loop=0, optimize=True); print("gif", (M / "wire.gif").stat().st_size // 1000, "kB")
    else:
        pg.locator("#name").fill(word); pg.locator("#nameForm button").click(); s0 = pg.evaluate("window.s0=WindTunnel.app.solver.steps")
        ok = run(pg, 400, "(WindTunnel.app.solver.steps-s0)*0.1/WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall>=130&&!!WindTunnel.app.last&&WindTunnel.app.last.settled")
        print(word, "settled" if ok else "NOT SETTLED", pg.evaluate("({st:WindTunnel.app.last.st,clear:WindTunnel.app.last.clear,level:WindTunnel.app.last.level,tall:WindTunnel.shapes.measure(WindTunnel.app.state.mask).tall})"), flush=True)
        pg.evaluate("(async()=>{window.ready=await WindTunnel.app.capture();await WindTunnel.app.usePreset('wire');WindTunnel.app.state.paused=false;await WindTunnel.app.soundOn()})()"); pg.wait_for_timeout(2500)
        v = pg.evaluate("""async word=>{const a=WindTunnel.app,w=t=>new Promise(r=>setTimeout(r,t)),wind=async(v,ms)=>{const from=a.state.wind,n=Math.round(ms/40);for(let i=1;i<=n;i++){a.state.wind=+(from+(v-from)*i/n).toFixed(1);a.controls();await w(40)}};
          let go;const begun=new Promise(r=>go=r),rec=a.record(19,go),log=[],note=k=>log.push([k,a.last&&+a.last.hz.toFixed(1),a.last&&a.last.settled,+a.last.level.toFixed(3)]);
          await begun;await w(3200);note('wire');await wind(18,2300);await w(1200);note('wind up');
          a.custom('',word);a.state.size=8;a.state.wind=12;await a.begin('word',window.ready,word);a.controls();await w(3600);note('word');
          await a.usePreset('wire');await w(2000);note('wire');await a.useTail('short');await w(3300);note('plate');
          const v=await rec,u=new Uint8Array(await v.blob.arrayBuffer());let t='';for(let i=0;i<u.length;i+=32768)t+=String.fromCharCode(...u.subarray(i,i+32768));return {ext:v.ext,data:btoa(t),log}}""", word)
        f = M / f"demo.{v['ext']}"; f.write_bytes(base64.b64decode(v["data"])); print(f, f.stat().st_size // 1000, "kB"); print(*v["log"], sep="\n")
    b.close()
