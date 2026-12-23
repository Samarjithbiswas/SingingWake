/* From force to sound.
 *
 * For a body much smaller than the sound wave it makes, Curle (1955,
 * doi 10.1098/rspa.1955.0191) gives the far sound pressure as
 *     p(t) = (1 / 4 pi c r) d/dt [ F . n ]
 * with F the force between body and air and n the direction to the listener.
 * So the waveform is the rate of change of the force. Nothing else is added.
 */
(function () {
'use strict';
const WindTunnel = window.WindTunnel = window.WindTunnel || {};

/* Force history, kept as coefficients: F / (1/2 rho U^2 size). */
class ForceLog {
  constructor(max) { this.max = max || 60000; this.clear(); }
  clear() { this.x = []; this.y = []; }
  push(pairs, scale) {
    for (let i = 0; i < pairs.length; i += 2) { this.x.push(pairs[i] * scale); this.y.push(pairs[i + 1] * scale); }
    const extra = this.x.length - this.max;
    if (extra > 4096) { this.x.splice(0, extra); this.y.splice(0, extra); }
  }
  get length() { return this.x.length; }
}

/* dt is the time between samples in units of size / wind speed.
   Returns d(coefficient)/d(time * U / size) toward the listener, lightly smoothed. */
function waveform(log, dt, angle, window) {
  const n = Math.min(log.length, Math.round(window / dt)), from = log.length - n;
  const c = Math.cos(angle), s = Math.sin(angle);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = c * log.x[from + i] + s * log.y[from + i];
  // Gaussian smoothing, 0.05 size/U wide: far shorter than a shedding cycle (about 5).
  const sd = 0.05 / dt, R = Math.max(1, Math.ceil(3 * sd)), k = [];
  let sum = 0;
  for (let j = -R; j <= R; j++) { const w = Math.exp(-0.5 * (j / sd) ** 2); k.push(w); sum += w; }
  const m = n - 2 * R - 2;
  if (m < 8) return new Float32Array(0);
  const g = new Float32Array(m + 2);
  for (let i = 0; i < m + 2; i++) { let a = 0; for (let j = 0; j < k.length; j++) a += k[j] * f[i + j]; g[i] = a / sum; }
  const d = new Float32Array(m);
  let mean = 0;
  for (let i = 0; i < m; i++) { d[i] = (g[i + 2] - g[i]) / (2 * dt); mean += d[i]; }
  mean /= m;
  for (let i = 0; i < m; i++) d[i] -= mean;
  return d;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
      }
    }
  }
}

/* Amplitude spectrum with a Hann window. freq step = 1 / (N * dt). */
function spectrum(sig, dt) {
  const n = sig.length;
  let N = 1024; while (N < 4 * n && N < 65536) N <<= 1;
  const re = new Float64Array(N), im = new Float64Array(N);
  let step = 1; while (n / step > N) step++;
  for (let i = 0; i < n; i++) re[i] = sig[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n));
  fft(re, im);
  const amp = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) amp[i] = 4 * Math.hypot(re[i], im[i]) / n;
  return { amp, df: 1 / (N * dt) };
}

function peak(sp, lo, hi) {
  let a = Math.max(1, Math.floor(lo / sp.df)), b = Math.min(sp.amp.length - 2, Math.ceil(hi / sp.df)), k = a;
  for (let i = a; i <= b; i++) if (sp.amp[i] > sp.amp[k]) k = i;
  const L = Math.log(sp.amp[k - 1] + 1e-30), M = Math.log(sp.amp[k] + 1e-30), R = Math.log(sp.amp[k + 1] + 1e-30);
  const den = L - 2 * M + R, off = Math.abs(den) > 1e-12 ? Math.max(-1, Math.min(1, 0.5 * (L - R) / den)) : 0;
  return { f: (k + off) * sp.df, amp: sp.amp[k] };
}

function rms(a) { let s = 0; for (const v of a) s += v * v; return a.length ? Math.sqrt(s / a.length) : 0; }

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
function note(hz) {
  if (!(hz > 0)) return null;
  const m = 69 + 12 * Math.log2(hz / 440), r = Math.round(m);
  return { name: NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1), cents: Math.round(100 * (m - r)) };
}

/* The solver runs slower than the real event, usually hundreds of times. The
 * worklet therefore plays the last few seconds of the solved waveform at its true
 * speed, as overlapping stretches that are lined up so the wave joins on smoothly,
 * and it takes in new flow as it arrives. */
const WORKLET = `
class FlowVoice extends AudioWorkletProcessor {
  constructor(){ super(); this.buf=null; this.rate=0; this.rateNow=0; this.gain=0; this.gainNow=0; this.a=null; this.b=null;
    this.port.onmessage=e=>{ const d=e.data; if(d.buf) this.buf=d.buf; if(d.rate!==undefined) this.rate=d.rate; if(d.gain!==undefined) this.gain=d.gain; }; }
  read(g,o){ const x=g.pos+o, i=Math.floor(x); if(i<0||i>=g.buf.length-1) return 0; const t=x-i; return g.buf[i]*(1-t)+g.buf[i+1]*t; }
  grain(prev){
    const buf=this.buf, len=Math.floor(buf.length/2), room=buf.length-len-1;
    let best=Math.floor(Math.random()*room);
    if(prev){ // slide the new stretch until it matches what is already playing
      const span=Math.max(8,Math.min(len/2, prev.len-prev.o)), M=48, h=span/M;
      const ref=[]; for(let j=0;j<M;j++) ref.push(this.read(prev,prev.o+j*h));
      const tryAt=s=>{ let c=0,e=1e-12; for(let j=0;j<M;j++){ const v=buf[Math.min(buf.length-1,Math.floor(s+j*h))]; c+=v*ref[j]; e+=v*v; } return c/Math.sqrt(e); };
      let top=-1e9; const st=Math.max(1,Math.floor(room/240));
      for(let s=0;s<room;s+=st){ const c=tryAt(s); if(c>top){ top=c; best=s; } }
      for(let s=Math.max(0,best-st);s<=Math.min(room,best+st);s++){ const c=tryAt(s); if(c>top){ top=c; best=s; } }
    }
    return {buf,pos:best,o:0,len};
  }
  process(_,outputs){
    const out=outputs[0][0]; if(!this.buf||this.buf.length<32||!(this.rate>0)) return true;
    if(!this.rateNow) this.rateNow=this.rate;
    if(!this.a) this.a=this.grain(null);
    for(let i=0;i<out.length;i++){
      this.rateNow+=(this.rate-this.rateNow)*0.0008; this.gainNow+=(this.gain-this.gainNow)*0.0004;
      if(!this.b && this.a.o>=this.a.len/2) this.b=this.grain(this.a);
      let v;
      if(this.b){
        const x=Math.min(1,this.b.o/(this.a.len/2)), w=0.5-0.5*Math.cos(Math.PI*x);
        v=this.read(this.a,this.a.o)*(1-w)+this.read(this.b,this.b.o)*w;
        this.b.o+=this.rateNow; this.a.o+=this.rateNow;
        if(x>=1){ this.a=this.b; this.b=null; }
      } else { v=this.read(this.a,this.a.o); this.a.o+=this.rateNow; }
      v*=this.gainNow; out[i]=v>0.5?0.5:(v<-0.5?-0.5:v);
    }
    for(let c=1;c<outputs[0].length;c++) outputs[0][c].set(out);
    return true;
  }
}
registerProcessor('flow-voice',FlowVoice);`;

class Voice {
  constructor() { this.volume = 0.5; this.level = 0; }
  async start(ctx) {
    this.ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.resume && !ctx) this.ctx.resume();
    if (!this.ctx.audioWorklet) throw new Error('This browser has no AudioWorklet.');
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await this.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    this.node = new AudioWorkletNode(this.ctx, 'flow-voice', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.connect(this.ctx.destination);
  }
  /* sig: waveform from above; perSecond: samples of it that pass in one real second. */
  update(sig, perSecond, silent) {
    if (!this.node) return;
    let top = 0; for (const v of sig) top = Math.max(top, Math.abs(v));
    // One fixed gain, so a quiet flow sounds quiet. It only turns down, never up.
    const g = silent || sig.length < 32 ? 0 : 0.5 * this.volume / Math.max(WindTunnel.LOUD, top);
    const msg = { rate: perSecond / this.ctx.sampleRate, gain: g };
    if (sig.length >= 32) msg.buf = sig;
    this.node.port.postMessage(msg);
  }
}
WindTunnel.LOUD = 1.5;   // waveform peak (coefficient units) that plays at full slider volume

Object.assign(WindTunnel, { ForceLog, waveform, spectrum, peak, rms, note, Voice, WORKLET, fft });
})();
