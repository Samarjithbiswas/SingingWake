/* Shapes as a grid of filled cells. Row 0 is the bottom of the tunnel. */
(function () {
'use strict';
const WindTunnel = window.WindTunnel = window.WindTunnel || {};
const W = 576, H = 320, CX = 150, CY = H / 2, D = 20;
// Drawing is kept away from the absorbing edges and the outlet.
const ZONE = { x0: 40, x1: 430, y0: 34, y1: H - 34 };

const inZone = (x, y) => x >= ZONE.x0 && x < ZONE.x1 && y >= ZONE.y0 && y < ZONE.y1;

function disc(m, cx, cy, r, v) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++)
    if (inZone(x, y) && (x - cx) ** 2 + (y - cy) ** 2 < r * r) m[y * W + x] = v;
}
function stroke(m, a, b, r, v) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
  for (let i = 0; i <= n; i++) disc(m, a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, r, v);
}
function rect(m, x0, y0, w, h) {
  for (let y = Math.round(y0); y < Math.round(y0 + h); y++) for (let x = Math.round(x0); x < Math.round(x0 + w); x++) if (inZone(x, y)) m[y * W + x] = 1;
}
/* Fill anything the canvas can draw. Heights are measured upward from the tunnel centre line. */
function paint(m, draw) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(0, H); g.scale(1, -1); g.translate(CX, CY); g.fillStyle = '#000';
  draw(g);
  const px = g.getImageData(0, 0, W, H).data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[4 * ((H - 1 - y) * W + x) + 3] > 127 && inZone(x, y)) m[y * W + x] = 1;
}
function poly(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill(); }

const wire = m => disc(m, CX, CY - 0.5, D / 2, 1);
// Smooth outlines, for the wire and what is put behind it. Other shapes keep the edges of their cells.
const round = (x, y) => (x - CX) ** 2 + (y - CY + 0.5) ** 2 < D * D / 4;
const behind = (len, half) => (x, y) => round(x, y) || (x >= CX && x < CX + len && Math.abs(y - CY + 0.5) < half((x - CX) / len));
const fill = (m, inside) => { for (let y = ZONE.y0; y < ZONE.y1; y++) for (let x = ZONE.x0; x < ZONE.x1; x++) if (inside(x, y)) m[y * W + x] = 1; };

function word(m, text) {
  const t = text.trim().slice(0, 12); if (!t) return;
  paint(m, g => {
    g.scale(1, -1); g.textBaseline = 'alphabetic';
    const font = s => `800 ${s}px system-ui, "Segoe UI", Arial, sans-serif`;
    let size = t.length === 1 ? 56 : 48;
    g.font = font(size);
    if ('letterSpacing' in g) g.letterSpacing = '2px';
    const width = g.measureText(t).width, room = ZONE.x1 - 70 - 60;
    if (width > room) { size = Math.floor(size * room / width); g.font = font(size); }
    const b = g.measureText(t);
    g.fillText(t, t.length === 1 ? -b.width / 2 : 70 - CX, (b.actualBoundingBoxAscent - b.actualBoundingBoxDescent) / 2);
  });
}

/* size: suggested real height in millimetres, wind: suggested speed in metres per second */
const PRESETS = {
  wire:  { name: 'Wire', size: 4, wind: 10, make: wire, about: 'A round wire. Eddies leave it from the top and the bottom in turn, and each pair is one beat of the tone.' },
  bar:   { name: 'Square bar', size: 6, wind: 12, make: m => rect(m, CX - 10, CY - 10, 20, 20), about: 'The air must let go at the front corners, so the wake is wider than behind a wire and the note is lower.' },
  plate: { name: 'Flat plate', size: 8, wind: 12, make: m => rect(m, CX - 2, CY - 12, 4, 24), about: 'A plate facing the wind has the widest wake for its size.' },
  wing:  { name: 'Wing', size: 12, wind: 15, make: m => paint(m, g => {
    // NACA 0012 thickness, tilted 20 degrees so that the flow separates
    g.rotate(-20 * Math.PI / 180); const c = 72, up = [], dn = [];
    for (let i = 0; i <= 40; i++) { const x = (1 - Math.cos(Math.PI * i / 40)) / 2, t = 0.6 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4) + 0.012; up.push([(x - .4) * c, t * c]); dn.unshift([(x - .4) * c, -t * c]); }
    poly(g, up.concat(dn)); }), about: 'A wing tilted 20 degrees, past the angle where the air can follow its upper side.' },
  car:   { name: 'Car', size: 40, wind: 30, make: m => paint(m, g => {
    poly(g, [[-48, -15], [-49, -4], [-44, 1], [-24, 4], [-10, 16], [20, 16], [38, 4], [48, 2], [49, -15]]);
    for (const x of [-29, 30]) { g.beginPath(); g.arc(x, -14, 8, 0, 7); g.fill(); } }), about: 'A model car, seen from the side, held in mid-air. There is no road here, and a real car is far more than this outline.' },
  comb:  { name: 'Three bars', size: 5, wind: 12, make: m => { for (const y of [-42, -7, 28]) rect(m, CX - 7, CY + y, 14, 14); }, about: 'Three bars, one gap and a half apart. Each has its own wake, and the wakes push on one another.' },
  letterA: { name: 'Letter A', size: 20, wind: 12, make: m => word(m, 'A'), about: 'A letter has several edges, so its eddies are less regular and so is its sound.' },
};

/* What can be put behind the wire, as a flat outline that is the same all along the wire. */
const tail = (name, inside) => ({ name, inside, make: m => fill(m, inside) });
const TAILS = {
  none:  tail('Bare wire', round),
  short: tail('Plate, 1 d', behind(D / 2 + D, () => 1)),
  long:  tail('Plate, 5 d', behind(D / 2 + 5 * D, () => 1)),
  fairing: tail('Fairing', behind(4 * D, s => D / 2 * (1 - s) ** 2 * (1 + 2 * s))),
};

/* Height across the wind of the tallest separate piece, and the box round everything. */
function measure(m) {
  const seen = new Uint8Array(W * H), stack = []; let tall = 0, x0 = W, x1 = -1, y0 = H, y1 = -1, cells = 0;
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || seen[s]) continue;
    let lo = H, hi = -1, n = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const k = stack.pop(), x = k % W, y = (k - x) / W; n++;
      lo = Math.min(lo, y); hi = Math.max(hi, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = k + i + j * W; if (m[q] && !seen[q]) { seen[q] = 1; stack.push(q); } }
    }
    cells += n; tall = Math.max(tall, hi - lo + 1);
  }
  return { tall, cells, x0, x1, y0, y1 };
}

/* Share link: run lengths inside the bounding box, as base64url. */
function encode(m) {
  const b = measure(m); if (!b.cells) return '';
  const out = [], put = v => { while (v > 127) { out.push(v & 127 | 128); v >>>= 7; } out.push(v); };
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1; [b.x0, b.y0, w, h].forEach(put);
  let v = 0, run = 0;
  for (let i = 0; i < w * h; i++) { const c = m[(b.y0 + Math.floor(i / w)) * W + b.x0 + i % w]; if (c === v) run++; else { put(run); v = c; run = 1; } }
  put(run);
  return btoa(String.fromCharCode(...out.slice(0, 60000))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(text) {
  try {
    if (!/^[\w-]{1,80000}$/.test(text)) return null;
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/')); let p = 0;
    const get = () => { let v = 0, k = 0, c; do { if (p >= s.length || k > 21) throw 0; c = s.charCodeAt(p++); v |= (c & 127) << k; k += 7; } while (c & 128); return v; };
    const x0 = get(), y0 = get(), w = get(), h = get(), m = new Uint8Array(W * H);
    if (!w || !h || !inZone(x0, y0) || !inZone(x0 + w - 1, y0 + h - 1)) return null;
    let i = 0, v = 0;
    while (i < w * h) { const run = get(); if (i + run > w * h) return null; if (v) for (let j = i; j < i + run; j++) m[(y0 + Math.floor(j / w)) * W + x0 + j % w] = 1; i += run; v ^= 1; }
    return measure(m).cells ? m : null;
  } catch (e) { return null; }
}

WindTunnel.shapes = { W, H, CX, CY, D, ZONE, PRESETS, TAILS, stroke, word, measure, encode, decode, blank: () => new Uint8Array(W * H) };
})();
