"""Shared helpers: a local file server, a browser, and a guard that lets a hot laptop rest."""
import functools, http.server, pathlib, shutil, subprocess, sys, threading, time

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parent.parent
LIMIT_C = 84          # start no burst above this temperature

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def serve():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_port}"

def temperature():
    if not shutil.which("nvidia-smi"): return 0
    r = subprocess.run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True)
    try: return int(r.stdout.split()[0])
    except (IndexError, ValueError): return 0

def rest(seconds=0, limit=LIMIT_C):
    if seconds: time.sleep(seconds)
    waited = 0
    while temperature() >= limit:
        time.sleep(15); waited += 15
        if waited > 1800: raise SystemExit("The graphics chip stayed hot for 30 minutes, stopping.")

def browser(p, software=False, discrete=False):
    args = ["--autoplay-policy=no-user-gesture-required", "--mute-audio"]
    args += ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if software else ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] + (["--force_high_performance_gpu"] if discrete else ["--force_low_power_gpu"])
    return p.chromium.launch(channel="chrome", args=args)

def run(pg, seconds, done="false", on=20, off=20):
    """Let the page's solver run for `seconds` in short bursts with rests, or until the script `done` is true."""
    left = seconds
    while left > 0:
        rest(); pg.evaluate("WindTunnel.app.state.paused=false"); t = time.time(); stop = False
        while time.time() - t < min(on, left) and not stop: pg.wait_for_timeout(250); stop = pg.evaluate(done)
        left -= time.time() - t; pg.evaluate("WindTunnel.app.state.paused=true"); time.sleep(off)
        if stop: return True
    return False
