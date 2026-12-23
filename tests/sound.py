"""Record video with the page's own recorder, then measure the pitch in the recorded sound track.
Needs numpy and imageio-ffmpeg. python tests/sound.py [folder for the recordings]"""
import base64, json, subprocess, sys
from pathlib import Path
import imageio_ffmpeg, numpy as np
from playwright.sync_api import sync_playwright
from common import *

def pitch(path):
    raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path), "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32); a = a[len(a) // 4:]          # skip the fade-in
    s = np.abs(np.fft.rfft(a * np.hanning(len(a)), 2 ** 21)); f = np.fft.rfftfreq(2 ** 21, 1 / 48000); s[f < 20] = 0
    f0 = f[s.argmax()]; frac = (s[abs(f - f0) < 0.06 * f0] ** 2).sum() / (s ** 2).sum()
    env = np.array([np.sqrt((x ** 2).mean()) for x in np.array_split(a, max(1, len(a) // 2400))])
    return dict(hz=round(float(f0), 1), peak=round(float(abs(a).max()), 3), rms=round(float(np.sqrt((a ** 2).mean())), 3), share_in_tone=round(float(frac), 3), level_wobble=round(float(env.std() / env.mean()), 3), seconds=round(len(a) / 48000, 1))

CASES = [("wire", {}, 12), ("bar", {}, 5), ("wire", {"wind": 25, "size": 3}, 5), ("wire", {"angle": 0}, 5), ("comb", {}, 5)]
if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "media"; out.mkdir(exist_ok=True); srv, url = serve(); rows = []
    with sync_playwright() as p:
        b = browser(p)
        for i, (preset, change, secs) in enumerate(CASES):
            rest(20); pg = b.new_page(viewport={"width": 1100, "height": 900}); pg.on("pageerror", lambda e: print("PAGE ERROR", e)); pg.goto(url + "/index.html")
            pg.evaluate("([k,c])=>{WindTunnel.app.usePreset(k).then(()=>Object.assign(WindTunnel.app.state,c))}", [preset, change]); pg.wait_for_timeout(4000)
            r = pg.evaluate("""async s=>{const v=await WindTunnel.app.record(s),u=new Uint8Array(await v.blob.arrayBuffer());let t='';for(let i=0;i<u.length;i+=32768)t+=String.fromCharCode(...u.subarray(i,i+32768));
              return {ext:v.ext,data:btoa(t),force:WindTunnel.app.last.hz}}""", secs)
            f = out / f"sound_{i}_{preset}.{r['ext']}"; f.write_bytes(base64.b64decode(r["data"])); m = pitch(f)
            print(preset, change, "force:", round(r["force"], 1), "heard:", m, "difference %.2f %%" % (100 * (m["hz"] / r["force"] - 1)), f.name, f.stat().st_size // 1000, "kB", flush=True); pg.close()
        b.close()
