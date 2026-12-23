/* Two-dimensional lattice Boltzmann wind tunnel on the graphics chip.
 *
 * D2Q9 lattice, two-relaxation-time collision (Ginzburg et al. 2008,
 * doi 10.4208/cicp.2008.v3.p519), bounce-back walls, and force by momentum
 * exchange (Ladd 1994). Everything is in lattice units: one cell,
 * one step, density one.
 *
 * Stored values are deviations from the fluid at rest, h = f - w, taken after
 * collision. That keeps far more digits than storing f itself.
 *   texture 0: h0 h1 h2 h3      texture 1: h4 h5 h6 h7
 *   texture 2: h8, density - 1, velocity x, velocity y
 *
 * Directions: 1 east, 2 north, 3 west, 4 south, 5 NE, 6 NW, 7 SW, 8 SE.
 */
(function () {
'use strict';
const WindTunnel = window.WindTunnel = window.WindTunnel || {};

const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
const CY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
const FORCE_W = 64, FORCE_LOOP = 128, FORCE_ROWS = 64;   // up to 8192 wall cells

const VERT = `#version 300 es
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); gl_Position=vec4(p*2.-1.,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;

// The solver needs 32-bit numbers. Where a device cannot draw into float textures the same
// bits go through integer textures, which every WebGL 2 device has, so the results are identical.
const FLOATS = `
#define GRID sampler2D
#define CELL vec4
#define GET(t,p) texelFetch(t,p,0)
#define PUT(v) (v)
`;
const BITS = `precision highp usampler2D;
#define GRID usampler2D
#define CELL uvec4
#define GET(t,p) uintBitsToFloat(texelFetch(t,p,0))
#define PUT(v) floatBitsToUint(v)
`;

const EQ = `
float eqd(float w,float cu,float dr,float uu){ return w*(dr+(1.+dr)*(3.*cu+4.5*cu*cu-1.5*uu)); }
`;

// Where along a link the wall lies, q = 0 to 1, for directions 1 to 4 (qa) and 5 to 8 (qb).
// Linear interpolation of Bouzidi, Firdaouss and Lallemand 2001, doi 10.1063/1.1399290.
// With q = 1/2 it is plain half-way bounce-back.
const WALL = `
uniform sampler2D qa,qb;
float wall(float q,float into,float behind,float back){ return q<.5?2.*q*into+(1.-2.*q)*behind:(into+(2.*q-1.)*back)/(2.*q); }
`;

const STEP = WALL + `
uniform GRID t0,t1,t2; uniform sampler2D mask;
uniform ivec2 size; uniform vec2 u0; uniform float nu, magic; uniform vec4 sponge; // side width, side strength, outlet width, outlet strength
uniform int periodic, init; uniform sampler2D start;
layout(location=0) out CELL o0; layout(location=1) out CELL o1; layout(location=2) out CELL o2;
const float W0=4./9., W1=1./9., W2=1./36.;
${EQ}
bool solid(ivec2 p){ return texelFetch(mask,p,0).r>.5; }
vec4 stored(ivec2 p){ // kept at every second cell, linear in between
  vec2 q=vec2(clamp(p,ivec2(0),size-1))*.5; ivec2 i=ivec2(q), m=size/2-1; vec2 f=fract(q); ivec2 j=min(i+1,m); i=min(i,m);
  return mix(mix(texelFetch(start,i,0),texelFetch(start,ivec2(j.x,i.y),0),f.x),mix(texelFetch(start,ivec2(i.x,j.y),0),texelFetch(start,j,0),f.x),f.y);
}
// Find where a population came from. kind 0: fluid, 1: wall, 2: outside, use the wind.
int src(ivec2 p, ivec2 c, out ivec2 s){
  s=p-c;
  if(periodic==1){ s=(s+size)%size; }
  else {
    if(s.x<0||s.y<0||s.y>=size.y) return 2;
    if(s.x>=size.x) s.x=size.x-1;
  }
  return solid(s)?1:0;
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  if(solid(p)){ o0=PUT(vec4(0.)); o1=o0; o2=o0; return; }
  float h0,h1,h2,h3,h4,h5,h6,h7,h8;
  if(init==2){ // pick up a stored flow: equilibrium plus the part that carries the viscous stress
    vec4 s=stored(p); vec2 v=s.yz, X=(stored(p+ivec2(1,0)).yz-stored(p-ivec2(1,0)).yz)*.5, Y=(stored(p+ivec2(0,1)).yz-stored(p-ivec2(0,1)).yz)*.5;
    float k=-(3.*nu+.5-1.)*3., d=dot(v,v), xx=X.x, yy=Y.y, xy=X.y+Y.x, t=(xx+yy)/3.;
    h0=eqd(W0,0.,s.x,d)-k*W0*t;
    h1=eqd(W1,v.x,s.x,d)+k*W1*(xx-t); h3=eqd(W1,-v.x,s.x,d)+k*W1*(xx-t); h2=eqd(W1,v.y,s.x,d)+k*W1*(yy-t); h4=eqd(W1,-v.y,s.x,d)+k*W1*(yy-t);
    h5=eqd(W2,v.x+v.y,s.x,d)+k*W2*(xx+yy+xy-t); h7=eqd(W2,-v.x-v.y,s.x,d)+k*W2*(xx+yy+xy-t); h6=eqd(W2,-v.x+v.y,s.x,d)+k*W2*(xx+yy-xy-t); h8=eqd(W2,v.x-v.y,s.x,d)+k*W2*(xx+yy-xy-t);
    o0=PUT(vec4(h0,h1,h2,h3)); o1=PUT(vec4(h4,h5,h6,h7)); o2=PUT(vec4(h8,s.x,v)); return;
  }
  float U2=dot(u0,u0);
  if(init==1){
    h0=eqd(W0,0.,0.,U2);
    h1=eqd(W1,u0.x,0.,U2); h3=eqd(W1,-u0.x,0.,U2); h2=eqd(W1,u0.y,0.,U2); h4=eqd(W1,-u0.y,0.,U2);
    h5=eqd(W2,u0.x+u0.y,0.,U2); h7=eqd(W2,-u0.x-u0.y,0.,U2); h6=eqd(W2,-u0.x+u0.y,0.,U2); h8=eqd(W2,u0.x-u0.y,0.,U2);
  } else {
    vec4 a=GET(t0,p), b=GET(t1,p), Q=texelFetch(qa,p,0), R=texelFetch(qb,p,0); float c8=GET(t2,p).x;
    ivec2 s; int k; h0=a.x;
#define BEHIND(t,x,y,c) GET(t,p+ivec2(x,y)).c
    k=src(p,ivec2( 1, 0),s); h1=k==0?GET(t0,s).y:(k==1?wall(Q.z,a.w,BEHIND(t0,1,0,w),a.y):eqd(W1, u0.x,0.,U2));
    k=src(p,ivec2( 0, 1),s); h2=k==0?GET(t0,s).z:(k==1?wall(Q.w,b.x,BEHIND(t1,0,1,x),a.z):eqd(W1, u0.y,0.,U2));
    k=src(p,ivec2(-1, 0),s); h3=k==0?GET(t0,s).w:(k==1?wall(Q.x,a.y,BEHIND(t0,-1,0,y),a.w):eqd(W1,-u0.x,0.,U2));
    k=src(p,ivec2( 0,-1),s); h4=k==0?GET(t1,s).x:(k==1?wall(Q.y,a.z,BEHIND(t0,0,-1,z),b.x):eqd(W1,-u0.y,0.,U2));
    k=src(p,ivec2( 1, 1),s); h5=k==0?GET(t1,s).y:(k==1?wall(R.z,b.w,BEHIND(t1,1,1,w),b.y):eqd(W2, u0.x+u0.y,0.,U2));
    k=src(p,ivec2(-1, 1),s); h6=k==0?GET(t1,s).z:(k==1?wall(R.w,c8,BEHIND(t2,-1,1,x),b.z):eqd(W2,-u0.x+u0.y,0.,U2));
    k=src(p,ivec2(-1,-1),s); h7=k==0?GET(t1,s).w:(k==1?wall(R.x,b.y,BEHIND(t1,-1,-1,y),b.w):eqd(W2,-u0.x-u0.y,0.,U2));
    k=src(p,ivec2( 1,-1),s); h8=k==0?GET(t2,s).x:(k==1?wall(R.y,b.z,BEHIND(t1,1,-1,z),c8):eqd(W2, u0.x-u0.y,0.,U2));
  }
  float dr=h0+h1+h2+h3+h4+h5+h6+h7+h8;
  vec2 u=vec2(h1-h3+h5-h6-h7+h8, h2-h4+h5+h6-h7-h8)/(1.+dr);
  float uu=dot(u,u);

  float n=nu, sg=0., so=0.;
  if(periodic==0){
    // Absorbing layers: they stop sound waves in the tunnel from ringing between its edges.
    float d=min(float(p.x),min(float(p.y),float(size.y-1-p.y)));
    float q=clamp(1.-d/sponge.x,0.,1.); sg=sponge.y*q*q;
    float e=clamp(1.-float(size.x-1-p.x)/sponge.z,0.,1.); so=sponge.w*e*e; n=nu+.08*e*e;
  }
  float tp=3.*n+.5, tm=magic/(3.*n)+.5, wp=1./tp, wm=1./tm;

  float e0=eqd(W0,0.,dr,uu);
  float e1=eqd(W1,u.x,dr,uu), e3=eqd(W1,-u.x,dr,uu), e2=eqd(W1,u.y,dr,uu), e4=eqd(W1,-u.y,dr,uu);
  float e5=eqd(W2,u.x+u.y,dr,uu), e7=eqd(W2,-u.x-u.y,dr,uu), e6=eqd(W2,-u.x+u.y,dr,uu), e8=eqd(W2,u.x-u.y,dr,uu);
  float P,M;
  h0-=wp*(h0-e0);
  P=.5*wp*(h1+h3-e1-e3); M=.5*wm*(h1-h3-e1+e3); h1-=P+M; h3-=P-M;
  P=.5*wp*(h2+h4-e2-e4); M=.5*wm*(h2-h4-e2+e4); h2-=P+M; h4-=P-M;
  P=.5*wp*(h5+h7-e5-e7); M=.5*wm*(h5-h7-e5+e7); h5-=P+M; h7-=P-M;
  P=.5*wp*(h6+h8-e6-e8); M=.5*wm*(h6-h8-e6+e8); h6-=P+M; h8-=P-M;

  if(sg>0.){
    h0+=sg*(eqd(W0,0.,0.,U2)-h0);
    h1+=sg*(eqd(W1,u0.x,0.,U2)-h1); h3+=sg*(eqd(W1,-u0.x,0.,U2)-h3); h2+=sg*(eqd(W1,u0.y,0.,U2)-h2); h4+=sg*(eqd(W1,-u0.y,0.,U2)-h4);
    h5+=sg*(eqd(W2,u0.x+u0.y,0.,U2)-h5); h7+=sg*(eqd(W2,-u0.x-u0.y,0.,U2)-h7); h6+=sg*(eqd(W2,-u0.x+u0.y,0.,U2)-h6); h8+=sg*(eqd(W2,u0.x-u0.y,0.,U2)-h8);
  }
  if(so>0.){ // the outlet only pulls the pressure back to normal and lets the wake leave
    float g=so*dr; h0-=g*W0; h1-=g*W1; h2-=g*W1; h3-=g*W1; h4-=g*W1; h5-=g*W2; h6-=g*W2; h7-=g*W2; h8-=g*W2;
  }
  o0=PUT(vec4(h0,h1,h2,h3)); o1=PUT(vec4(h4,h5,h6,h7)); o2=PUT(vec4(h8,dr,u));
}`;

// Force on the shape: every link that crosses its surface hands over what goes in
// plus what comes back, times its direction.
const FORCE = WALL + `
uniform GRID t0,t1,t2; uniform sampler2D cells; uniform int count;
out CELL o;
void main(){
  int row=int(gl_FragCoord.y), base=row*${FORCE_LOOP}; vec2 F=vec2(0.);
  for(int k=0;k<${FORCE_LOOP};k++){
    if(base+k>=count) break;
    vec4 c=texelFetch(cells,ivec2(k,row),0); ivec2 p=ivec2(c.xy); int m=int(c.z);
    vec4 a=GET(t0,p), b=GET(t1,p); float h8=GET(t2,p).x;
    vec4 Q=texelFetch(qa,p,0), R=texelFetch(qb,p,0);
#define LINK(bit,q,into,behind,back,c) if((m&bit)!=0) F+=(into+wall(q,into,behind,back))*vec2 c;
    LINK(1,  Q.x,a.y,GET(t0,p+ivec2(-1, 0)).y,a.w,( 1., 0.))
    LINK(2,  Q.y,a.z,GET(t0,p+ivec2( 0,-1)).z,b.x,( 0., 1.))
    LINK(4,  Q.z,a.w,GET(t0,p+ivec2( 1, 0)).w,a.y,(-1., 0.))
    LINK(8,  Q.w,b.x,GET(t1,p+ivec2( 0, 1)).x,a.z,( 0.,-1.))
    LINK(16, R.x,b.y,GET(t1,p+ivec2(-1,-1)).y,b.w,( 1., 1.))
    LINK(32, R.y,b.z,GET(t1,p+ivec2( 1,-1)).z,h8 ,(-1., 1.))
    LINK(64, R.z,b.w,GET(t1,p+ivec2( 1, 1)).w,b.y,(-1.,-1.))
    LINK(128,R.w,h8 ,GET(t2,p+ivec2(-1, 1)).x,b.z,( 1.,-1.))
  }
  o=PUT(vec4(F,0.,1.));
}`;

function program(gl, fs, vs) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vs || VERT], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
      throw new Error('Shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error('Program: ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}

function texture(gl, internal, w, h, format, type, data, filter) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function target(gl, textures) {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  return { f, ok: gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE };
}

function bind(gl, prog, name, unit, tex) {
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(prog.u[name], unit);
}

/* For each fluid cell that touches the shape, which of its eight links hit it. */
function wallCells(mask, W, H, wrap) {
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (mask[y * W + x]) continue;
    let bits = 0;
    for (let i = 1; i < 9; i++) {
      let X = x + CX[i], Y = y + CY[i];
      if (wrap) { X = (X + W) % W; Y = (Y + H) % H; }
      else if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      if (mask[Y * W + X]) bits |= 1 << (i - 1);
    }
    if (bits) out.push(x, y, bits);
  }
  return out;
}

class Solver {
  /* opt: W, H, U (wind in cells per step), nu, every (steps between force samples),
     periodic, side/outlet absorbing layers, onForce(Float32Array of fx,fy pairs) */
  constructor(gl, opt) {
    this.gl = gl;
    Object.assign(this, { W: 512, H: 256, U: 0.1, nu: 0.017, every: 4, periodic: false, magic: 3 / 16,
      side: 16, sideStrength: 0.1, outlet: 60, outletStrength: 0.05, onForce: null }, opt);
    if (gl.getParameter(gl.MAX_DRAW_BUFFERS) < 3) throw new Error('This device cannot draw into three textures at once.');
    this.storage = 'float textures';
    if (!gl.getExtension('EXT_color_buffer_float') || opt.forceBits || !this._alloc(gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
      this.storage = 'integer textures';
      if (!this._alloc(gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT)) throw new Error('This device refused the solver textures.');
    }
    this.head = HEAD + (this.storage === 'float textures' ? FLOATS : BITS);
    this.mask = new Uint8Array(this.W * this.H);
    this.maskTex = texture(gl, gl.R8, this.W, this.H, gl.RED, gl.UNSIGNED_BYTE, this.mask);
    this.cellTex = texture(gl, gl.RGBA32F, FORCE_LOOP, FORCE_ROWS, gl.RGBA, gl.FLOAT, null);
    this.qTex = [0, 1].map(() => texture(gl, gl.RGBA32F, this.W, this.H, gl.RGBA, gl.FLOAT, new Float32Array(this.W * this.H * 4).fill(0.5)));
    this.pStep = program(gl, this.head + STEP); this.pForce = program(gl, this.head + FORCE);
    this.count = 0; this.rows = 0; this.now = 0; this.steps = 0; this.col = 0;
    this.pending = []; this.free = [];
    this.uy = 0; this.epoch = 0;
    this.reset();
  }
  _alloc(internal, format, type) {
    const gl = this.gl;
    this.format = format; this.type = type;
    this.sets = [0, 1].map(() => { const t = [0, 1, 2].map(() => texture(gl, internal, this.W, this.H, format, type)); return { t, ...target(gl, t) }; });
    this.forceTex = texture(gl, internal, FORCE_W, FORCE_ROWS, format, type);
    this.forceFb = target(gl, [this.forceTex]);
    return this.sets.every(s => s.ok) && this.forceFb.ok && gl.getError() === 0;
  }
  /* inside(x, y), if given, is the smooth outline; without it walls lie half-way between cells. */
  setMask(mask, inside) {
    const gl = this.gl;
    this.mask.set(mask);
    const bytes = this.mask.map(v => v ? 255 : 0);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RED, gl.UNSIGNED_BYTE, bytes);
    const list = wallCells(this.mask, this.W, this.H, this.periodic);
    this._outline(list, inside);
    const n = list.length / 3, max = FORCE_LOOP * FORCE_ROWS;
    this.tooIntricate = n > max;
    this.count = Math.min(n, max); this.rows = Math.max(1, Math.ceil(this.count / FORCE_LOOP));
    const data = new Float32Array(max * 4);
    for (let k = 0; k < this.count; k++) { data[4 * k] = list[3 * k]; data[4 * k + 1] = list[3 * k + 1]; data[4 * k + 2] = list[3 * k + 2]; }
    gl.bindTexture(gl.TEXTURE_2D, this.cellTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FORCE_LOOP, FORCE_ROWS, gl.RGBA, gl.FLOAT, data);
  }
  _outline(list, inside) {
    if (!inside && !this.smooth) return;
    this.smooth = !!inside;
    const gl = this.gl, W = this.W, q = [0, 1].map(() => new Float32Array(W * this.H * 4).fill(0.5)), wet = (x, y) => x >= 0 && y >= 0 && x < W && y < this.H && !this.mask[y * W + x];
    if (inside) for (let k = 0; k < list.length; k += 3) for (let i = 1; i < 9; i++) if (list[k + 2] >> (i - 1) & 1) {
      const x = list[k], y = list[k + 1];
      if (!wet(x - CX[i], y - CY[i])) continue;                       // a one-cell gap: keep half-way
      let lo = 0, hi = 1; for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (inside(x + m * CX[i], y + m * CY[i])) hi = m; else lo = m; }
      q[i < 5 ? 0 : 1][4 * (y * W + x) + (i - 1) % 4] = Math.max(0.01, hi);
    }
    q.forEach((data, i) => { gl.bindTexture(gl.TEXTURE_2D, this.qTex[i]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, this.H, gl.RGBA, gl.FLOAT, data); });
  }
  reset() { this._draw(true); this.steps = 0; this.col = 0; this.epoch++; }
  /* field: density - 1 and velocity (three of four numbers) at every second cell */
  restore(field) {
    const gl = this.gl;
    if (!this.startTex) this.startTex = texture(gl, gl.RGBA32F, this.W / 2, this.H / 2, gl.RGBA, gl.FLOAT, field);
    else { gl.bindTexture(gl.TEXTURE_2D, this.startTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W / 2, this.H / 2, gl.RGBA, gl.FLOAT, field); }
    this._draw(2); this.col = 0; this.epoch++;
  }
  _draw(init) {
    const gl = this.gl, a = this.sets[this.now], b = this.sets[1 - this.now], P = this.pStep;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, this.W, this.H); gl.useProgram(P.p);
    bind(gl, P, 't0', 0, a.t[0]); bind(gl, P, 't1', 1, a.t[1]); bind(gl, P, 't2', 2, a.t[2]); bind(gl, P, 'mask', 3, this.maskTex); bind(gl, P, 'qa', 4, this.qTex[0]); bind(gl, P, 'qb', 5, this.qTex[1]);
    gl.uniform2i(P.u.size, this.W, this.H); gl.uniform2f(P.u.u0, this.U, this.uy);
    gl.uniform1f(P.u.nu, this.nu); gl.uniform1f(P.u.magic, this.magic);
    gl.uniform4f(P.u.sponge, this.side, this.sideStrength, this.outlet, this.outletStrength);
    gl.uniform1i(P.u.periodic, this.periodic ? 1 : 0); gl.uniform1i(P.u.init, init ? +init : 0);
    if (!this.startTex) this.startTex = texture(gl, gl.RGBA32F, this.W / 2, this.H / 2, gl.RGBA, gl.FLOAT, null);
    bind(gl, P, 'start', 6, this.startTex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.now = 1 - this.now;
  }
  _force() {
    const gl = this.gl, a = this.sets[this.now], P = this.pForce;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.forceFb.f); gl.viewport(this.col, 0, 1, this.rows); gl.useProgram(P.p);
    bind(gl, P, 't0', 0, a.t[0]); bind(gl, P, 't1', 1, a.t[1]); bind(gl, P, 't2', 2, a.t[2]); bind(gl, P, 'cells', 3, this.cellTex); bind(gl, P, 'qa', 4, this.qTex[0]); bind(gl, P, 'qb', 5, this.qTex[1]);
    gl.uniform1i(P.u.count, this.count);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (++this.col === FORCE_W) this.flush();
  }
  step(n) {
    for (let i = 0; i < n; i++) {
      this._draw(false); this.steps++;
      if (this.steps % this.every === 0) this._force();
    }
  }
  /* Start copying the finished force samples to the processor without waiting for them. */
  flush() {
    if (!this.col) return;
    const gl = this.gl, w = this.col, h = this.rows, bytes = w * h * 16;
    const buf = this.free.pop() || gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.forceFb.f);
    gl.readPixels(0, 0, w, h, this.format, this.type, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending.push({ buf, w, h, bytes, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), epoch: this.epoch });
    this.col = 0; gl.flush();
  }
  /* Collect whatever has arrived, oldest first. */
  poll(wait) {
    const gl = this.gl;
    while (this.pending.length) {
      const q = this.pending[0];
      if (wait) gl.finish();
      else {
        const s = gl.clientWaitSync(q.sync, 0, 0);
        if (s === gl.TIMEOUT_EXPIRED) return;
      }
      this.pending.shift(); gl.deleteSync(q.sync);
      const px = new Float32Array(q.bytes / 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, q.buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.free.push(q.buf);
      if (q.epoch !== this.epoch) continue;
      const out = new Float32Array(q.w * 2);
      for (let c = 0; c < q.w; c++) {
        let x = 0, y = 0;
        for (let r = 0; r < q.h; r++) { const k = 4 * (r * q.w + c); x += px[k]; y += px[k + 1]; }
        out[2 * c] = x; out[2 * c + 1] = y;
      }
      if (this.onForce) this.onForce(out);
    }
  }
  /* Density and velocity of the whole field; for tests only, this one does wait. */
  readField() {
    const gl = this.gl, a = this.sets[this.now];
    if (!this.readFb) this.readFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.t[2], 0);
    const px = new Float32Array(this.W * this.H * 4);
    gl.readPixels(0, 0, this.W, this.H, this.format, this.type, this.type === gl.FLOAT ? px : new Uint32Array(px.buffer));
    return px;
  }
  get fieldTexture() { return this.sets[this.now].t[2]; }
}

Object.assign(WindTunnel, { Solver, gl: { program, texture, target, bind, HEAD }, wallCells });
})();
