/* The page: draws the solved field, turns the force log into sound, handles input. */
(function () {
'use strict';
const WindTunnel = window.WindTunnel, S = WindTunnel.shapes, { W, H } = S, $ = id => document.getElementById(id);
const U = 0.1;                 // wind in the solver, cells per step
const EVERY = 4;               // steps between force samples
const AIR = 1.2;               // kg per cubic metre
const WINDOW = 50;             // length of flow that is listened to, in heights of shape / wind speed (about 9 beats)
const BARE = { 60: 0.0938, 100: 0.2668, 150: 0.4511, 250: 0.7338 };  // bare wire level on this grid, tests/run_checks.py

let word = '';
const state = { mask: S.blank(), size: 4, wind: 10, field: 'speed', angle: 90, re: 150, tool: 'draw', grid: false, paused: false, preset: 'wire', tail: 'none', inside: null };
let gl, solver, log = new WindTunnel.ForceLog(), voice = null, tall = S.D, box = null, sinceChange = 0, push = true, held = null, next = null, nextAt = 0, turn = 0, last = null, results = {}, recording = null;

/* ---------- drawing the field ---------- */
const FIELD = `
uniform GRID t2; uniform sampler2D mask; uniform ivec2 size; out vec4 o;
vec2 vel(ivec2 p){ return GET(t2,clamp(p,ivec2(0),size-1)).zw; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 a=GET(t2,p);
  float w=.5*(vel(p+ivec2(1,0)).y-vel(p-ivec2(1,0)).y-vel(p+ivec2(0,1)).x+vel(p-ivec2(0,1)).x);
  o=vec4(w,length(a.zw),a.y,texelFetch(mask,p,0).r); }`;
const VIEW = `
uniform sampler2D field, near, map; uniform vec4 rect; uniform vec2 size, px; uniform int kind, grid; uniform vec2 range; out vec4 o;
void main(){
  vec2 c=rect.xy+rect.zw*gl_FragCoord.xy/px;           // position in cells
  vec4 f=grid==1?texelFetch(near,ivec2(c),0):texture(field,c/size);
  float v=kind==0?f.x:(kind==1?f.y:f.z), t=clamp((v-range.x)/(range.y-range.x),0.,1.);
  vec3 col=texture(map,vec2((t*255.+.5)/256.,.5)).rgb;
  float s=grid==1?step(.5,f.w):smoothstep(.45,.55,f.w);
  col=mix(col,kind==1?vec3(.96):vec3(.20,.25,.31),s);
  if(kind==1&&grid==0) col=mix(col,vec3(.09,.13,.17),smoothstep(.12,.3,f.w)*(1.-smoothstep(.6,.8,f.w)));
  if(grid==1){ vec2 w=rect.zw/px, q=fract(c); if(q.x<w.x||q.y<w.y) col=mix(col,s>.5?vec3(1.):vec3(0.),.22); }
  o=vec4(col,1.);
}`;
// Colour stops: speed uses viridis (Smith and van der Walt, public domain); the other two run through white at zero.
const MAPS = {
  speed: ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'],
  both: ['#0b3c7d', '#2f74b5', '#86b6d9', '#dbe9f3', '#ffffff', '#fbe3d6', '#eda680', '#c8553a', '#7f1420'],
};
function ramp(stops) {
  const rgb = stops.map(s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16))), out = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) { const x = i / 255 * (rgb.length - 1), k = Math.min(rgb.length - 2, Math.floor(x)), t = x - k; for (let c = 0; c < 3; c++) out[4 * i + c] = rgb[k][c] * (1 - t) + rgb[k + 1][c] * t; out[4 * i + 3] = 255; }
  return out;
}
const mapBytes = { speed: ramp(MAPS.speed), both: ramp(MAPS.both) };
let pField, pView, fieldTex, fieldFb, mapTex = {}, sampler;

/* ---------- real units ---------- */
const metres = () => state.size / 1000;
const cell = () => metres() / tall;                                  // metres per cell
const stepTime = () => cell() * U / state.wind;                      // seconds per step
const beat = () => state.wind / metres();                            // one over (size / wind)
const dtSample = () => EVERY * U / tall;                             // sample spacing in size / wind
const nice = x => { const p = 10 ** Math.floor(Math.log10(x)), m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
const fmt = x => { const a = Math.abs(x); if (a === 0) return '0'; const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3; return (a >= 10000 ? Math.round(x).toLocaleString('en-GB') : String(+x.toFixed(d))).replace('-', '−'); };
const hzText = f => f >= 1000 ? (f / 1000).toFixed(2) + ' kHz' : f >= 100 ? Math.round(f) + ' Hz' : f.toFixed(1) + ' Hz';

function scaleOf(field) {                                            // colour range in real units, and how to get there
  const w = state.wind;
  if (field === 'speed') { const top = [2, 3, 4, 6, 8, 12, 16, 20, 24, 30, 40, 50, 60, 80, 100].find(v => v >= 1.45 * w); return { kind: 1, lo: 0, hi: top, unit: 'm/s', per: w / U, map: 'speed', name: 'Air speed' }; }
  if (field === 'pressure') { const top = nice(0.7 * AIR * w * w); return { kind: 2, lo: -top, hi: top, unit: 'Pa', per: AIR * w * w / (3 * U * U), map: 'both', name: 'Pressure against still air' }; }
  const top = nice(3 * beat()); return { kind: 0, lo: -top, hi: top, unit: '1/s', per: 1 / stepTime(), map: 'both', name: 'Vorticity (spin of the air)' };
}
function viewRect(aspect) {
  if (!state.grid) return [0, 0, W, H];
  const cells = Math.max(48, Math.min(150, $('view').clientWidth / 6)), w = cells, h = cells / aspect;
  const cx = box && box.cells ? box.x0 + Math.min(w * .42, (box.x1 - box.x0) / 2 + w * .1) : S.CX, cy = box && box.cells ? (box.y0 + box.y1) / 2 : S.CY;
  return [Math.max(0, Math.min(W - w, cx - w * .42)), Math.max(0, Math.min(H - h, cy - h / 2)), w, h];
}

function drawField() {
  const cv = $('view'), G = WindTunnel.gl, sc = scaleOf(state.field);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fieldFb.f); gl.viewport(0, 0, W, H); gl.useProgram(pField.p);
  G.bind(gl, pField, 't2', 0, solver.fieldTexture); G.bind(gl, pField, 'mask', 1, solver.maskTex); gl.uniform2i(pField.u.size, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height); gl.useProgram(pView.p);
  G.bind(gl, pView, 'field', 0, fieldTex); G.bind(gl, pView, 'near', 1, fieldTex); G.bind(gl, pView, 'map', 2, mapTex[sc.map]);
  gl.uniform4fv(pView.u.rect, viewRect(cv.width / cv.height)); gl.uniform2f(pView.u.size, W, H); gl.uniform2f(pView.u.px, cv.width, cv.height);
  gl.uniform1i(pView.u.kind, sc.kind); gl.uniform1i(pView.u.grid, state.grid ? 1 : 0); gl.uniform2f(pView.u.range, sc.lo / sc.per, sc.hi / sc.per);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ---------- two-dimensional drawings: all take (context, x, y, width, height, font size) so the video can reuse them ---------- */
const INK = '#17212c', SOFT = '#55616e', LINE = '#d5dbe2', BLUE = '#0b5cad', RUST = '#a8482b', FONT = 'system-ui,"Segoe UI",Roboto,Arial,sans-serif';
function label(g, text, x, y, px, col, align, weight) { g.font = `${weight || 400} ${px}px ${FONT}`; g.fillStyle = col; g.textAlign = align || 'left'; g.fillText(text, x, y); return g.measureText(text).width; }
function plate(g, text, x, y, px, align) { g.font = `400 ${px}px ${FONT}`; const w = g.measureText(text).width; g.fillStyle = 'rgba(255,255,255,.86)'; g.fillRect(align === 'right' ? x - w - 5 : x - 5, y - px, w + 10, px * 1.4); label(g, text, x, y, px, INK, align); }

const timeText = s => s < 1 ? (s * 1000).toFixed(s < 0.1 ? 2 : 1) + ' ms' : s.toFixed(2) + ' s';
const lengthText = m => m >= 1 ? fmt(m) + ' m' : m >= 0.001 ? fmt(+(m * 1000).toPrecision(2)) + ' mm' : fmt(+(m * 1e6).toPrecision(2)) + ' µm';
function drawOver(g, x, y, w, h, px, cellsWide) {
  const perCell = w / cellsWide, long = nice(cellsWide * 0.16 * cell()), L = long / cell() * perCell, m = px * .8, by = y + h - m;
  g.fillStyle = 'rgba(255,255,255,.86)'; g.fillRect(x + m - 6, by - px * 1.75, L + 12, px * 2.1);
  g.fillStyle = INK; g.fillRect(x + m, by - 3, L, 3); g.fillRect(x + m, by - 8, 1.5, 8); g.fillRect(x + m + L - 1.5, by - 8, 1.5, 8);
  label(g, lengthText(long), x + m + L / 2, by - px * .6, px, INK, 'center');
  plate(g, 'Time ' + timeText(elapsed), x + w - m, y + px * 1.4, px, 'right');
  plate(g, 'Wind ' + fmt(state.wind) + ' m/s →', x + m, y + px * 1.4, px);
  if (state.grid) plate(g, '1 square = 1 cell = ' + lengthText(cell()), x + w - m, by - px * .3, px, 'right');
}
function drawBar(g, x, y, w, h, px) {
  const sc = scaleOf(state.field), stops = MAPS[sc.map], bar = h - px * 1.35, grad = g.createLinearGradient(x, 0, x + w, 0);
  stops.forEach((s, i) => grad.addColorStop(i / (stops.length - 1), s)); g.fillStyle = grad; g.fillRect(x, y, w, bar);
  g.strokeStyle = '#7d8894'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, w - 1, bar - 1);
  if (state.field === 'speed') { // the wind before it meets the shape
    const X = x + w * state.wind / sc.hi; g.fillStyle = INK; g.fillRect(X - 1, y - px * .3, 2, bar + px * .3); label(g, 'wind', X - 5, y + bar * .5 + px * .36, px, '#fff', 'right', 600);
  }
  for (let i = 0; i <= 4; i++) { const v = sc.lo + (sc.hi - sc.lo) * i / 4, X = x + w * i / 4; label(g, fmt(+v.toPrecision(3)) + (i === 4 ? ' ' + sc.unit : ''), X, y + h - px * .15, px, INK, i === 0 ? 'left' : i === 4 ? 'right' : 'center'); }
}
let yTop = 0;
function drawForce(g, x, y, w, h, px) {
  // Force per metre of length, across the wind and along it. The right-hand edge is now.
  const q = 0.5 * AIR * state.wind ** 2 * metres(), dt = dtSample(), span = 42, n = Math.min(log.length, Math.round(span / dt)), from = log.length - n;
  const L = px * 4.1, R = px * .4, T = px * (w > 760 ? 1.75 : 2.9), B = px * 1.5, pw = w - L - R, ph = h - T - B;
  let top = 0.3; for (let i = from; i < log.length; i += 4) top = Math.max(top, Math.abs(log.x[i]), Math.abs(log.y[i]));
  const want = Math.min(top, 6) * 1.1; yTop = yTop ? yTop + (want - yTop) * (want > yTop ? 0.3 : 0.03) : want;
  const X = t => x + L + pw * (1 - t / span), Y = c => y + T + ph * (0.5 - c / (2 * yTop));
  label(g, 'Force on the shape, newtons per metre of its length', x, y + px, px, SOFT);
  const tick = nice(yTop * q * 0.6), dec = tick / q; g.lineWidth = 1;
  for (const k of [-1, 0, 1]) { const yy = Math.round(Y(k * dec)) + .5; g.strokeStyle = k ? '#e6eaee' : '#aab4bf'; g.beginPath(); g.moveTo(x + L, yy); g.lineTo(x + L + pw, yy); g.stroke(); label(g, fmt(+(k * tick).toPrecision(2)), x + L - px * .4, yy + px * .35, px, SOFT, 'right'); }
  const real = span / beat(), tt = nice(real / (w > 760 ? 6 : 4)), by = y + h - px * .25;
  for (let t = 0; t <= real * .93; t += tt) { const xx = X(t * beat()); label(g, t ? '−' + timeText(t).replace(/\.0+ /, ' ').replace(/(\.\d*?)0+ /, '$1 ') : 'now', xx, by, px, SOFT, t ? 'center' : 'right'); }
  g.save(); g.beginPath(); g.rect(x + L, y + T, pw, ph); g.clip(); g.lineWidth = Math.max(1.6, px * .15); g.lineJoin = 'round';
  const stepi = Math.max(1, Math.floor(n / (pw * 1.5)));
  for (const [arr, col] of [[log.x, RUST], [log.y, BLUE]]) { g.strokeStyle = col; g.beginPath(); let first = true; for (let i = log.length - 1; i >= from; i -= stepi) { const xx = X((log.length - 1 - i) * dt), yy = Y(arr[i]); first ? g.moveTo(xx, yy) : g.lineTo(xx, yy); first = false; } g.stroke(); }
  g.restore();
  g.font = `600 ${px}px ${FONT}`; const a = w > 760 ? 'up and down' : 'up/down', b = w > 760 ? 'along the wind' : 'along';
  if (w > 760) { let xx = x + w - R; g.font = `600 ${px}px ${FONT}`; label(g, b, xx, y + px, px, RUST, 'right', 600); xx -= g.measureText(b).width + px * 1.2; label(g, a, xx, y + px, px, BLUE, 'right', 600); }
  else { label(g, a, x + L + 4, y + px * 2.3, px, BLUE, 'left', 600); label(g, b, x + L + 4 + g.measureText(a + '  ').width, y + px * 2.3, px, RUST, 'left', 600); }
}
function drawSpectrum(g, x, y, w, h, px) {
  const lo = 20, hi = 20000, B = px * 1.5, T = px * .6, pw = w, ph = h - B - T, X = f => x + pw * Math.log(f / lo) / Math.log(hi / lo);
  g.strokeStyle = LINE; g.lineWidth = 1;
  for (const f of [20, 100, 1000, 10000, 20000]) { const xx = X(f); g.beginPath(); g.moveTo(xx, y + T); g.lineTo(xx, y + T + ph); g.stroke(); label(g, f >= 1000 ? f / 1000 + ' kHz' : f + ' Hz', xx, y + h - px * .3, px, SOFT, f === 20 ? 'left' : f === 20000 ? 'right' : 'center'); }
  if (!last || !last.sp) return;
  const { amp, df } = last.sp; let top = 1e-3; for (const v of amp) if (v > top) top = v;
  g.beginPath(); g.moveTo(x, y + T + ph);
  for (let i = 0; i <= pw; i += 1) { const f0 = lo * (hi / lo) ** (i / pw), f1 = lo * (hi / lo) ** ((i + 1) / pw), a = Math.max(Math.ceil(1.5 / last.have / df), Math.floor(f0 / beat() / df)), b = Math.ceil(f1 / beat() / df); let m = 0; for (let k = a; k <= b && k < amp.length; k++) m = Math.max(m, amp[k]); const d = Math.max(0, 1 + 20 * Math.log10(m / top + 1e-9) / 50); g.lineTo(x + i, y + T + ph * (1 - d)); }
  g.lineTo(x + pw, y + T + ph); g.closePath(); g.fillStyle = '#cfe0f1'; g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1.5; g.stroke();
  label(g, 'top 50 dB', x + 4, y + T + px, px, SOFT);
}
function fit(cv) { const r = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); } const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return [g, 0, 0, w, h]; }

/* ---------- shape changes ---------- */
function changed(gentle) {
  const beat0 = last ? last.beat : 0, dtSample0 = dtSample();
  box = S.measure(state.mask); tall = Math.max(4, box.tall || S.D);
  solver.setMask(state.mask, state.inside); solver.nu = Math.max(0.003, U * tall / state.re);
  if (last && last.tone) held = { sig: last.sig, per: beat0 / dtSample0, hz: last.hz };
  if (!box.cells) held = null;
  next = null; log.clear(); solver.epoch++; solver.col = 0; sinceChange = solver.steps; push = gentle !== true; last = null; yTop = 0;
  $('quieten').hidden = state.preset !== 'wire'; texts();
}
function usePreset(key) { word = ''; const p = S.PRESETS[key]; state.preset = key; state.tail = 'none'; state.mask = S.blank(); p.make(state.mask); state.size = p.size; state.wind = p.wind; state.inside = key === 'wire' ? S.TAILS.none.inside : null; results = {}; $('about').textContent = p.about; controls(); changed(); return begin(key); }
function useTail(key) { state.tail = key; state.mask = S.blank(); state.inside = S.TAILS[key].inside; S.TAILS[key].make(state.mask); controls(); changed(true); return begin(key === 'none' ? 'wire' : 'wire-' + key); }
/* Take up the stored flow of a preset, if there is one for this Reynolds number. */
async function begin(key, given, called) {
  if (called) word = called;
  const mine = ++turn; if (state.re !== 150) return false;
  const file = given || await WindTunnel.start.load(key); if (!file || mine !== turn) return false;
  const m = S.decode(file.mask); if (!m) return false;
  const s = await WindTunnel.start.unpack(file, W, H, EVERY * U / S.measure(m).tall); if (mine !== turn) return false;
  state.mask = m; changed(true); solver.uy = 0; solver.restore(s.field); log.x = s.past.x; log.y = s.past.y; next = s.next; nextAt = 0;
  sinceChange = solver.steps - Math.ceil((WINDOW + 11) * tall / U); held = null; listen(); speak(); readout(); return true;
}
/* Store the present flow as a start state. The solver runs on for a moment to record what follows. */
async function capture() {
  const was = state.paused; state.paused = true; solver.flush(); solver.poll(true);
  const field = solver.readField(), i0 = log.length - 1, n = Math.ceil((WindTunnel.start.AFTER * tall / U + 64) / EVERY) * EVERY;
  for (let i = 0; i < n; i += 64) { solver.step(64); solver.flush(); solver.poll(true); await new Promise(r => setTimeout(r, 0)); }
  elapsed += n * stepTime(); state.paused = was; return WindTunnel.start.pack(state.mask, field, W, H, log, i0, dtSample());
}
function custom(text, w) { turn++; word = w || ''; state.inside = null; if (state.preset) { state.preset = null; controls(); } $('about').textContent = text; }

/* ---------- listening ---------- */
function listen() {
  const dt = dtSample(), age = (solver.steps - sinceChange) * U / tall, have = Math.max(0, Math.min(WINDOW, age - 10));   // skip the starting push
  if (!box || !box.cells || have < 9) { last = null; return; }
  const sig = WindTunnel.waveform(log, dt, state.angle * Math.PI / 180, have);
  if (sig.length < 32) { last = null; return; }
  if (!isFinite(sig[0]) || !isFinite(sig[sig.length - 1])) { recover(); return; }
  const sp = WindTunnel.spectrum(sig, dt), pk = WindTunnel.peak(sp, Math.max(0.05, 1.5 / have), 2), level = WindTunnel.rms(sig);
  // Share of the energy near the peak: near one for a clear tone, small for a jumble. Leakage of the Hann window is two bins of 1/have each side.
  let near = 0, all = 0; for (let i = 1; i < sp.amp.length; i++) { const e = sp.amp[i] ** 2, f = i * sp.df; all += e; if (Math.abs(f - pk.f) < 2.2 / have) near += e; }
  last = { sig, sp, st: pk.f, level, clear: near / all, have };
  // Settled: the full window is heard and its two halves are equally loud.
  const half = sig.length >> 1, a = WindTunnel.rms(sig.subarray(0, half)), b = WindTunnel.rms(sig.subarray(half));
  const steady = have >= WINDOW - 0.5 && (level < 0.02 || Math.abs(a - b) < 0.04 * (a + b));
  last.beat = beat(); last.hz = pk.f * last.beat; last.settled = steady; last.tone = level > 0.02 && last.clear > 0.35;
  if (have > 25 && state.preset === 'wire' && state.angle === 90) { results[state.tail] = { st: pk.f, level, tone: last.tone, settled: steady }; compare(); }
}
function readout() {
  const n = $('noteName'), h = $('noteHz'); let hint = '';
  if (!box || !box.cells) { n.textContent = '·'; h.textContent = 'draw something'; }
  else if (!last) { n.textContent = '…'; h.textContent = held && voice ? 'settling, you still hear the last shape' : 'settling'; }
  else if (!last.tone) { n.textContent = '·'; h.textContent = last.level <= 0.02 ? 'no regular eddies' : 'no single note'; }
  else {
    const t = WindTunnel.note(last.hz); n.textContent = last.hz >= 16 && last.hz < 20000 ? t.name : '·'; h.textContent = hzText(last.hz) + (last.settled ? '' : ', settling');
    if (last.hz < 30) hint = `At ${hzText(last.hz)} this is too low to hear. Make the shape smaller or the wind faster.`;
    else if (last.hz > 12000) hint = 'This is too high for the page to play cleanly, so it is silent. Make the shape larger or the wind slower.';
  }
  if (solver.tooIntricate) hint = 'This drawing has more edge than the force sum can hold, so part of it is not counted.';
  if (voice && voice.ctx.state !== 'running') hint = 'The browser is holding the sound back. Press the button again.';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
  const slow = 1 / (rate * stepTime());
  $('numbers').textContent = last ? `Pitch × size ÷ wind speed (the Strouhal number): ${last.st.toFixed(3)}. The picture runs ${slow > 1.5 ? 'about ' + (+slow.toPrecision(2)).toLocaleString('en-GB') + ' times slower than life' : 'at about life speed'}. ${last.have.toFixed(0)} of ${WINDOW} units of flow heard. Shape height ${tall} cells. Solver numbers: 32-bit, in ${solver.storage}.` : '';
}
function speak() {
  if (!voice) return;
  if (!last && held && box.cells) { voice.update(held.sig, held.per, state.paused || held.hz > 12000); return; }   // the last shape's solved sound, until the new one has its own
  const quiet = state.paused || !last || last.hz > 12000;
  voice.update(last ? last.sig : new Float32Array(0), beat() / dtSample(), quiet);
}
const db = (r, b) => { const v = 20 * Math.log10(r / b); return v < -40 ? 'more than 40 dB quieter' : Math.abs(v) < 0.5 ? 'the same' : Math.abs(v).toFixed(0) + ' dB ' + (v < 0 ? 'quieter' : 'louder'); };
function compare() {
  const body = $('compare').tBodies[0], base = results.none ? results.none.level : BARE[state.re], rows = Object.keys(S.TAILS).map(k => {
    const r = results[k]; return [S.TAILS[k].name, !r ? (k === state.tail ? 'measuring' : 'press its button') : r.tone ? hzText(r.st * beat()) : 'no tone', !r ? '' : (k === 'none' ? 'reference' : db(r.level, base)) + (r.settled ? '' : ', still settling')]; });
  body.replaceChildren(...rows.map(r => { const tr = document.createElement('tr'); r.forEach(t => { const td = document.createElement('td'); td.textContent = t; tr.append(td); }); return tr; }));
}
function recover() { solver.nu *= 1.5; solver.reset(); log.clear(); sinceChange = 0; last = null; $('said').textContent = 'The flow became unstable, so it was started again with thicker air.'; }

/* ---------- the clock ---------- */
let elapsed = 0, rate = 0, budget = 0, goal = 2400, lastT = 0, lastListen = 0, lastText = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const gap = Math.min(0.1, (t - lastT) / 1000 || 0.016); lastT = t;
  if (gl.isContextLost()) return;
  if (!state.paused) {
    // Keep only a few unread force samples in flight; that is how the page learns that the chip is behind.
    goal = solver.pending.length > 3 ? Math.max(300, goal * 0.93) : Math.min(2400, goal * 1.01);
    budget = Math.min(48, budget + goal * gap); const n = solver.pending.length > 8 ? 0 : Math.floor(budget / EVERY) * EVERY; budget -= n;
    const k = 8 * tall / U, s = solver.steps - sinceChange; solver.uy = push && s < k ? 0.2 * U * Math.sin(2 * Math.PI * s / k) : 0;   // a brief sideways push starts the wake sooner
    if (n) { solver.step(n); solver.flush(); elapsed += n * stepTime(); } rate += ((n / gap) - rate) * 0.03;
  }
  solver.poll();
  drawField();
  const o = fit($('over')), px = o[3] < 500 ? 11 : 13; drawOver(...o, px, viewRect(o[3] / o[4])[2]);
  drawForce(...fit($('force')), px);
  if (recording) recording.compose();
  if (t - lastListen > 160) { lastListen = t; listen(); speak(); if ($('details').open) drawSpectrum(...fit($('spectrum')), px); }
  if (t - lastText > 300) { lastText = t; readout(); }
}
function resize() { const cv = $('view'), r = Math.min(2, window.devicePixelRatio || 1), w = Math.min(1600, Math.round(cv.clientWidth * r)); cv.width = w; cv.height = Math.round(w * H / W); bar(); }
function bar() { drawBar(...fit($('barCanvas')), window.innerWidth < 600 ? 11 : 13); }

/* ---------- controls ---------- */
const sizeOf = v => +(10 ** (v / 100 * Math.log10(2000))).toPrecision(2), sliderOf = s => Math.log10(s) / Math.log10(2000) * 100;   // 1 mm to 2 m
const press = (id, key, val) => document.querySelectorAll('#' + id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset[key] === String(val)));
function controls() {
  $('wind').value = state.wind; $('size').value = sliderOf(state.size); texts();
  press('presets', 'k', state.preset); press('tails', 'k', state.tail); press('fields', 'f', state.field); press('angles', 'a', state.angle); press('reynolds', 'r', state.re);
  for (const k of ['draw', 'erase']) $(k).setAttribute('aria-pressed', state.tool === k);
  $('grid').setAttribute('aria-pressed', state.grid); $('pause').setAttribute('aria-pressed', state.paused); $('pause').textContent = state.paused ? 'Go on' : 'Pause';
}
function texts() {
  $('windOut').textContent = `${fmt(state.wind)} m/s (${Math.round(state.wind * 3.6)} km/h)`; $('sizeOut').textContent = lengthText(metres());
  const real = state.wind * metres() / 1.5e-5;
  $('reText').textContent = `Speed times size divided by the air's stickiness. The solved flow uses ${state.re}; your shape in real air would have about ${(+real.toPrecision(2)).toLocaleString('en-GB')}.`;
  $('barName').textContent = scaleOf(state.field).name; bar(); compare();
}
function buttons(id, items, key, fn) { $(id).replaceChildren(...Object.entries(items).map(([k, v]) => { const b = document.createElement('button'); b.textContent = v.name; b.dataset[key] = k; b.onclick = () => fn(k); return b; })); }

function pointer(e) {
  const r = $('view').getBoundingClientRect(), v = viewRect(r.width / r.height);
  return { x: v[0] + v[2] * (e.clientX - r.left) / r.width, y: v[1] + v[3] * (1 - (e.clientY - r.top) / r.height) };
}
function wireInput() {
  let from = null, dirty = false; const cv = $('view');
  const mark = e => { const p = pointer(e); S.stroke(state.mask, from || p, p, state.tool === 'draw' ? 4.5 : 9, state.tool === 'draw' ? 1 : 0); from = p; if (!dirty) { dirty = true; requestAnimationFrame(() => { dirty = false; state.inside = null; solver.setMask(state.mask); }); } };
  cv.addEventListener('pointerdown', e => { if (e.button) return; cv.setPointerCapture(e.pointerId); custom('Your own shape. The tone settles a few seconds after you stop drawing.'); mark(e); });
  cv.addEventListener('pointermove', e => { if (from) (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]).forEach(mark); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { if (from) { from = null; changed(); } });

  buttons('presets', S.PRESETS, 'k', usePreset); buttons('tails', S.TAILS, 'k', useTail);
  $('draw').onclick = () => { state.tool = 'draw'; controls(); }; $('erase').onclick = () => { state.tool = 'erase'; controls(); };
  $('clear').onclick = () => { held = null; state.mask = S.blank(); custom('Draw in the picture with a mouse or a finger.'); state.tool = 'draw'; controls(); changed(); };
  $('nameForm').onsubmit = e => { e.preventDefault(); const t = $('name').value; if (!t.trim()) return; state.mask = S.blank(); S.word(state.mask, t); custom('The first letter takes the wind and shelters the rest.', t.trim()); state.size = 20; state.wind = 12; controls(); changed(); };
  $('wind').oninput = e => { state.wind = +e.target.value; texts(); }; $('size').oninput = e => { state.size = sizeOf(+e.target.value); texts(); };
  document.querySelectorAll('#fields button').forEach(b => b.onclick = () => { state.field = b.dataset.f; controls(); });
  document.querySelectorAll('#angles button').forEach(b => b.onclick = () => { state.angle = +b.dataset.a; controls(); });
  document.querySelectorAll('#reynolds button').forEach(b => b.onclick = () => { state.re = +b.dataset.r; results = {}; controls(); changed(); });
  $('grid').onclick = () => { state.grid = !state.grid; controls(); }; $('pause').onclick = () => { state.paused = !state.paused; controls(); };
  $('volume').oninput = e => { if (voice) voice.volume = +e.target.value; };
  $('sound').onclick = async () => { if (voice && voice.ctx.state === 'running') { voice.ctx.close(); voice = null; } else await soundOn(); soundButton(); };
  $('share').onclick = share; $('record').onclick = record;
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (voice) document.hidden ? voice.ctx.suspend() : voice.ctx.resume(); });
}
function soundButton() { $('sound').textContent = voice ? 'Silence' : 'Hear it'; $('sound').setAttribute('aria-pressed', !!voice); }
async function soundOn() {
  if (voice) { await voice.ctx.resume(); return; }
  const v = new WindTunnel.Voice(); v.volume = +$('volume').value;
  try { await v.start(); voice = v; } catch (e) { $('said').textContent = 'No sound: ' + e.message; }
}

/* ---------- link and video ---------- */
function link() { return location.href.split('#')[0] + '#v=1&' + (state.preset ? 'p=' + state.preset + '&t=' + state.tail : 's=' + S.encode(state.mask)) + '&d=' + state.size + '&w=' + state.wind + '&r=' + state.re + '&f=' + state.field; }
async function share() {
  const u = link(); if (!box.cells) { $('said').textContent = 'Draw something first.'; return; }
  try { await navigator.clipboard.writeText(u); $('said').textContent = 'Link copied. It holds the whole shape.'; } catch (e) { history.replaceState(null, '', u); $('said').textContent = 'The link is now in the address bar.'; }
}
function fromLink() {
  const q = new URLSearchParams(location.hash.slice(1)); if (q.get('v') !== '1') return false;
  const p = q.get('p'), t = q.get('t'), known = Object.hasOwn(S.PRESETS, p || ''), m = known ? null : S.decode(q.get('s') || ''); if (!m && !known) return false;
  const num = (k, lo, hi, d) => { const v = parseFloat(q.get(k)); return v >= lo && v <= hi ? v : d; };
  if (known) { usePreset(p); if (p === 'wire' && Object.hasOwn(S.TAILS, t || '')) useTail(t); } else { state.mask = m; custom('A shape from a shared link.'); }
  state.size = num('d', 1, 2000, 10); state.wind = num('w', 1, 60, 10); state.re = [60, 100, 150, 250].includes(+q.get('r')) ? +q.get('r') : 150;
  if (['vorticity', 'speed', 'pressure'].includes(q.get('f'))) state.field = q.get('f'); controls(); changed(); if (known) begin(p === 'wire' && state.tail !== 'none' ? 'wire-' + state.tail : p); return true;
}
function composer() {
  const c = document.createElement('canvas'); c.width = 720; c.height = 1280; const g = c.getContext('2d');
  const compose = () => {
    const v = $('view'), side = v.height, share = side / v.width, left = state.grid ? 0 : Math.min(1 - share, 0.06) * v.width;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 720, 1280);
    label(g, 'A wind tunnel you can hear', 36, 74, 40, INK, 'left', 700);
    const what = state.preset === 'wire' ? (state.tail === 'none' ? 'A wire' : 'A wire with a ' + { short: 'short plate', long: 'long plate', fairing: 'fairing' }[state.tail]) : state.preset ? S.PRESETS[state.preset].name : word ? '\u201c' + word + '\u201d' : 'A drawn shape';
    label(g, `${what}, ${lengthText(metres())} tall, ${fmt(state.wind)} m/s wind`, 36, 116, 26, SOFT);
    g.drawImage(v, left, 0, side, side, 36, 146, 648, 648); g.strokeStyle = LINE; g.strokeRect(36, 146, 648, 648);
    drawOver(g, 36, 146, 648, 648, 22, viewRect(v.width / v.height)[2] * share);
    label(g, scaleOf(state.field).name, 36, 832, 22, INK); drawBar(g, 36, 844, 648, 58, 21);
    drawForce(g, 36, 922, 648, 190, 20);
    const drop = state.preset === 'wire' && state.tail !== 'none' && results[state.tail] && results[state.tail].settled ? db(results[state.tail].level, results.none ? results.none.level : BARE[state.re]) : '';
    if (drop) label(g, drop + ' than the bare wire', 684, 1194, 28, INK, 'right', 600);
    const tone = last && last.tone, w = label(g, tone ? WindTunnel.note(last.hz).name : '…', 36, 1194, 62, BLUE, 'left', 700); label(g, tone ? hzText(last.hz) + (last.settled ? '' : ', settling') : 'settling', 36 + w + 20, 1194, 30, INK);
    label(g, 'Sound calculated from the solved force, 2D model', 36, 1240, 20, SOFT); label(g, 'samarjithbiswas.com', 684, 1240, 20, SOFT, 'right');
  };
  const card = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 720, 1280); label(g, WindTunnel.NAME, 360, 610, 72, INK, 'center', 700); label(g, 'A wind tunnel you can hear', 360, 668, 30, SOFT, 'center'); label(g, 'samarjithbiswas.com', 360, 1220, 22, SOFT, 'center'); };
  return { canvas: c, compose, card };
}
/* The first recording after the browser starts freezes for some seconds while the video encoder wakes up.
   Spend that time on a recording nobody keeps. Its first data show that the encoder is awake. */
let warm = false;
async function warmUp(canvas, type) {
  if (warm) return;
  const s = canvas.captureStream(30), rec = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 6e6 }), t0 = performance.now(); let awake = false;
  rec.ondataavailable = e => { if (e.data.size) awake = true; };
  rec.start(200); while (!awake && performance.now() - t0 < 9000) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 500));
  await new Promise(r => { rec.onstop = r; rec.stop(); }); s.getTracks().forEach(t => t.stop()); warm = true;
}
async function record(seconds, begun) {
  const say = t => { $('said').textContent = t; }, secs = typeof seconds === 'number' ? seconds : 12;
  if (recording) return;
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { say('This browser cannot record video.'); return; }
  await soundOn(); soundButton();
  const r = composer(); r.compose(); const stream = r.canvas.captureStream(30); let tap = null;
  if (voice) { tap = voice.ctx.createMediaStreamDestination(); voice.node.connect(tap); stream.addTrack(tap.stream.getAudioTracks()[0]); }
  const type = ['video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  $('record').disabled = true; recording = r; say('Getting the recorder ready');
  try { await warmUp(r.canvas, type); } catch (e) { /* the recording itself will tell */ }
  let rec; try { rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6, audioBitsPerSecond: 160000 }); } catch (e) { say('This browser cannot record video.'); recording = null; $('record').disabled = false; return; }
  const parts = []; rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const done = new Promise(res => { rec.onstop = res; });
  rec.start(500); if (begun) begun();
  for (let i = secs; i > 0; i--) { say(`Recording, ${i} s left`); if (i === 2) r.compose = r.card; await new Promise(res => setTimeout(res, 1000)); }
  rec.stop(); await done; recording = null; $('record').disabled = false; stream.getTracks().forEach(t => t.stop());
  if (tap && voice) try { voice.node.disconnect(tap); } catch (e) { /* the sound was switched off meanwhile */ }
  const blob = new Blob(parts, { type }), ext = type.includes('mp4') ? 'mp4' : 'webm';
  if (typeof seconds === 'number') return { blob, ext };
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = WindTunnel.NAME + '.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  say(`Saved ${a.download}, ${(blob.size / 1e6).toFixed(1)} MB.`);
}

/* ---------- start ---------- */
document.title = WindTunnel.NAME + ': a wind tunnel you can hear'; $('title').textContent = WindTunnel.NAME;
function problem(text) { $('problem').textContent = text; $('problem').hidden = false; $('app').hidden = true; }
function start() {
  gl = $('view').getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false });
  if (!gl || /[?&]nowebgl/.test(location.search)) return problem('This browser cannot run the wind tunnel: it needs WebGL 2 graphics. A recent Chrome, Edge, Firefox or Safari (15 or later) has it. If yours should, check that hardware acceleration is switched on.');
  try {
    gl.getExtension('EXT_color_buffer_half_float');
    solver = new WindTunnel.Solver(gl, { W, H, U, every: EVERY, onForce: p => { const k = 2 / (U * U * tall); if (next && (nextAt = WindTunnel.start.handOver(next, p, nextAt, k)) >= next.x.length) next = null; log.push(p, k); }, forceBits: /[?&]integer/.test(location.search) });
    const G = WindTunnel.gl; pField = G.program(gl, solver.head + FIELD); pView = G.program(gl, G.HEAD + VIEW);
    fieldTex = G.texture(gl, gl.RGBA16F, W, H, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR); fieldFb = G.target(gl, [fieldTex]);
    if (!fieldFb.ok) throw new Error('It cannot draw the solved field.');
    for (const k in mapBytes) mapTex[k] = G.texture(gl, gl.RGBA8, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, mapBytes[k], gl.LINEAR);
  } catch (e) { return problem('This device cannot run the wind tunnel. ' + e.message); }
  $('view').addEventListener('webglcontextlost', e => { e.preventDefault(); problem('The graphics chip was reset. Reload the page to go on.'); if (voice) { voice.ctx.close(); voice = null; } });
  wireInput();   resize(); if (!fromLink()) usePreset('wire'); resize();
  requestAnimationFrame(frame);
  setTimeout(async () => { for (const k of Object.keys(S.PRESETS).concat(Object.keys(S.TAILS).slice(1).map(k => 'wire-' + k))) await WindTunnel.start.load(k); }, 1500);
  WindTunnel.app = { state, solver, log, usePreset, useTail, record, soundOn, link, get voice() { return voice; }, get last() { return last; }, get rate() { return rate; }, get elapsed() { return elapsed; }, results: () => results, beat, dtSample, changed, begin, capture, custom, controls, get held() { return held; }, skip: n => { elapsed += n * stepTime(); } };
}
start();
})();
