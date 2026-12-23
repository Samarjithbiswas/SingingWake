/* Start states: a settled flow, solved earlier by this same program, so that a preset sounds at once.
 *
 * A start holds the density and velocity at every second cell, the force history that led up to
 * that moment, and the force for a short while after it. The solver picks the flow up from there.
 * The first moments after a restart are slightly disturbed, so the stored force covers them and
 * then hands over to the live one.
 */
(function () {
'use strict';
const WindTunnel = window.WindTunnel, PER = 20, AFTER = 6, BEFORE = 53;    // samples per unit of size / wind; units after and before
const Q = 2500, QF = 6000;                                   // counts per unit of velocity or density, and of force coefficient

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
function cubic(a, x) { const n = a.length, i = Math.max(0, Math.min(n - 2, Math.floor(x))), t = x - i, p = a[Math.max(0, i - 1)], q = a[i], r = a[i + 1], s = a[Math.min(n - 1, i + 2)]; return q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p))); }
const resample = (a, from, to, n) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = cubic(a, from + (to - from) * i / (n - 1)); return o; };

/* log: arrays x, y; i0: index of the moment of capture; dt: sample spacing in size / wind */
async function pack(mask, field, W, H, log, i0, dt) {
  const w = W / 2, h = H / 2, n = (BEFORE + AFTER) * PER + 1, a = new Int16Array(3 * w * h + 2 * n); let k = 0;
  for (const c of [1, 2, 3]) for (let y = 0; y < h; y++) { let last = 0; for (let x = 0; x < w; x++) { const v = Math.round(field[4 * (2 * y * W + 2 * x) + c] * Q); a[k++] = v - last; last = v; } }
  for (const s of [log.x, log.y]) { let last = 0; for (const f of resample(s, i0 - BEFORE / dt, i0 + AFTER / dt, n)) { const v = Math.round(f * QF); a[k++] = v - last; last = v; } }
  const raw = new Uint8Array(a.buffer), split = new Uint8Array(raw.length), m = a.length; for (let i = 0; i < m; i++) { split[i] = raw[2 * i]; split[m + i] = raw[2 * i + 1]; }
  const z = await through(split, new CompressionStream('deflate')); let t = ''; for (let i = 0; i < z.length; i += 32768) t += String.fromCharCode(...z.subarray(i, i + 32768));
  return { mask: WindTunnel.shapes.encode(mask), data: btoa(t) };
}
async function unpack(s, W, H, dt) {
  const z = Uint8Array.from(atob(s.data), c => c.charCodeAt(0)), split = await through(z, new DecompressionStream('deflate')), m = split.length / 2, raw = new Uint8Array(2 * m);
  for (let i = 0; i < m; i++) { raw[2 * i] = split[i]; raw[2 * i + 1] = split[m + i]; }
  const a = new Int16Array(raw.buffer), w = W / 2, h = H / 2, n = (BEFORE + AFTER) * PER + 1, field = new Float32Array(4 * w * h); let k = 0;
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) { let v = 0; for (let x = 0; x < w; x++) { v += a[k++]; field[4 * (y * w + x) + c] = v / Q; } }
  const out = { mask: WindTunnel.shapes.decode(s.mask), field, past: {}, next: {} }, P = Math.round(BEFORE / dt), N = Math.round(AFTER / dt);
  for (const c of ['x', 'y']) { let v = 0; const f = new Float32Array(n); for (let i = 0; i < n; i++) { v += a[k++]; f[i] = v / QF; }
    out.past[c] = Array.from({ length: P }, (_, i) => cubic(f, (BEFORE - (P - 1 - i) * dt) * PER)); out.next[c] = Array.from({ length: N }, (_, i) => cubic(f, (BEFORE + (i + 1) * dt) * PER)); }
  return out;
}
/* Mix the stored force into the live one: all stored for half of AFTER, then fading over. */
function handOver(next, pairs, i, scale) {
  const n = next.x.length;
  for (let k = 0; k < pairs.length; k += 2, i++) { if (i >= n) return n; const u = Math.max(0, 2 * i / n - 1), w = u * u * (3 - 2 * u); pairs[k] = pairs[k] * w + next.x[i] / scale * (1 - w); pairs[k + 1] = pairs[k + 1] * w + next.y[i] / scale * (1 - w); }
  return i;
}
/* Files in starts/ are scripts, so that the page also works when opened straight from the disc. */
const files = {}, waiting = {};
WindTunnel.addStart = (key, s) => { files[key] = s; };
function load(key) {
  return waiting[key] || (waiting[key] = new Promise(res => {
    if (!window.DecompressionStream) return res(null);
    if (files[key]) return res(files[key]);
    const el = document.createElement('script'); el.src = `starts/${key}.js`; el.onload = () => res(files[key] || null); el.onerror = () => res(null); document.head.append(el);
  }));
}
WindTunnel.start = { pack, unpack, handOver, load, AFTER, BEFORE };
})();
