import * as T from './three.module.min.js';
/* «Стриж»: раскачка на световом тросе над закатным городом.
   Порядок файла: утилиты, рендер, город, герой, звук, ввод, физика, камера, задания, интерфейс, цикл. */

// ---------- утилиты ----------
const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const UP = V(0, 1, 0);
function hash(i, j, k = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
const isTouch = matchMedia('(pointer:coarse)').matches;

const save = { sparks: 0, up: [0, 0, 0, 0], sens: 1, snd: true, done: 0, learned: false };
try { Object.assign(save, JSON.parse(localStorage.getItem('strizh1') || '{}')); } catch { }
const store = () => { try { localStorage.setItem('strizh1', JSON.stringify(save)); } catch { } };

// ---------- рендер и небо ----------
const SUN = V(.38, .4, .83).normalize();
const sunG = `vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)})`;
// Дымка теплеет в сторону солнца: общая для всех материалов сцены.
T.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\nvarying vec3 vFogV;\n#endif`;
T.ShaderChunk.fog_vertex = `#ifdef USE_FOG\nvFogV = mvPosition.xyz;\n#endif`;
T.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\nuniform vec3 fogColor; varying vec3 vFogV; uniform float fogDensity;\n#endif`;
T.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 float fd = length(vFogV); float ff = 1.-exp(-fogDensity*fogDensity*fd*fd);
 float fs = max(dot(vFogV/fd, mat3(viewMatrix)*${sunG}),0.);
 gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, vec3(1.,.66,.36), pow(fs,3.)*.75), ff);
#endif`;

const renderer = new T.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
let pr = Math.min(devicePixelRatio || 1, isTouch ? 1.5 : 1.75);
renderer.setPixelRatio(pr);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene();
scene.fog = new T.FogExp2(0xd99a93, .00235);
const cam = new T.PerspectiveCamera(65, 1, .3, 3000);
function resize() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

scene.add(new T.HemisphereLight(0x9fb4e8, 0xb9795e, 1.75));
const sun = new T.DirectionalLight(0xffb878, 3.6);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 10, far: 700 });
sun.shadow.bias = -.0006; sun.shadow.normalBias = .5;
scene.add(sun, sun.target);

const sky = new T.Mesh(new T.SphereGeometry(2000, 32, 20), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: 0 } },
  vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 d;uniform float t;
  float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.;a*=.5;}return s;}
  void main(){vec3 v=normalize(d);float y=max(v.y,0.),s=max(dot(v,${sunG}),0.);
   vec3 c=mix(vec3(.85,.50,.42),vec3(.42,.40,.62),smoothstep(0.,.32,y));c=mix(c,vec3(.10,.22,.42),smoothstep(.25,.95,y));
   c=mix(c,vec3(1.,.62,.30),pow(s,5.)*.7);c+=vec3(1.,.55,.22)*pow(s,40.)*.6+vec3(1.,.9,.7)*smoothstep(.9988,.9993,s)*3.;
   vec2 q=v.xz/(v.y+.16);float k=fb(q*vec2(.8,1.7)+t*.006);float m=smoothstep(.48,.78,k)*smoothstep(.02,.2,v.y);
   vec3 cl=mix(vec3(.55,.36,.50),vec3(1.,.70,.48),smoothstep(.75,.5,k)*.6+pow(s,4.)*.6);c=mix(c,cl,m*.75);
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
  }`
}));
sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);

// ---------- геометрия ----------
// Склейка простых форм в одну с вершинными цветами.
function merge(parts) {
  const pos = [], nor = [], col = [], c = new T.Color();
  for (const [g, color, x = 0, y = 0, z = 0] of parts) {
    const q = g.index ? g.toNonIndexed() : g, P = q.attributes.position, N = q.attributes.normal; c.set(color);
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i) + x, P.getY(i) + y, P.getZ(i) + z); nor.push(N.getX(i), N.getY(i), N.getZ(i)); col.push(c.r, c.g, c.b); }
  }
  const o = new T.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]]) o.setAttribute(n, new T.Float32BufferAttribute(a, 3));
  return o;
}
const box = (x, y, z) => new T.BoxGeometry(x, y, z), cyl = (a, b, h, n = 8) => new T.CylinderGeometry(a, b, h, n), ico = (r, d = 1) => new T.IcosahedronGeometry(r, d);
const matProp = new T.MeshLambertMaterial({ vertexColors: true });
const matGlow = new T.MeshBasicMaterial({ vertexColors: true });
const _m = new T.Matrix4(), _q = new T.Quaternion(), _s = V(), _p = V(), _c = new T.Color();
class Pool {
  constructor(geo, mat, max, cast = false, colored = false) {
    this.m = new T.InstancedMesh(geo, mat, max); this.max = max; this.n = 0; this.colored = colored;
    this.m.frustumCulled = false; this.m.castShadow = cast; this.m.receiveShadow = cast; scene.add(this.m);
    if (colored) this.m.setColorAt(0, _c.set(0xffffff));
  }
  add(x, y, z, sx = 1, sy = sx, sz = sx, ry = 0, color) {
    if (this.n >= this.max) return;
    _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, ry), _s.set(sx, sy, sz)); this.m.setMatrixAt(this.n, _m);
    if (this.colored) this.m.setColorAt(this.n, _c.set(color)); this.n++;
  }
  begin() { this.n = 0; }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; if (this.colored) this.m.instanceColor.needsUpdate = true; }
}

// ---------- город ----------
const P = 84, HS = 31, R = isTouch ? 6 : 8;     // шаг квартала, половина застройки, радиус показа
const matB = new T.MeshLambertMaterial();
matB.onBeforeCompile = s => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 bL,bN,bW;varying vec4 bS;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
    bS=vec4(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz),fract(sin(dot(instanceMatrix[3].xz,vec2(12.98,78.23)))*4375.5));
    bL=position*bS.xyz;bN=normal;bW=(instanceMatrix*vec4(position,1.)).xyz;`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 bL,bN,bW;varying vec4 bS;float hh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
    float band(float x,float w,float a){return smoothstep(.5-w-a,.5-w+a,x)*(1.-smoothstep(.5+w-a,.5+w+a,x));}`)
    .replace('#include <emissivemap_fragment>', `
    vec3 view=normalize(bW-cameraPosition);
    if(abs(bN.y)<.5){
      float u=abs(bN.x)>.5?bL.z:bL.x, wd=abs(bN.x)>.5?bS.z:bS.x, v=bW.y, k=bS.w;
      vec2 cs=k<.4?vec2(3.1,3.7):k<.72?vec2(2.3,4.1):vec2(5.2,3.4), w=k<.4?vec2(.27,.31):k<.72?vec2(.44,.40):vec2(.43,.24);
      float cols=max(floor(wd/cs.x),1.);cs.x=wd/cols;
      vec2 g=vec2(u/cs.x+cols*.5,v/cs.y), id=floor(g), f=fract(g), a=fwidth(g);
      float far=smoothstep(.35,1.1,max(a.x,a.y));a=clamp(a,.002,.5);
      float win=mix(band(f.x,w.x,a.x)*band(f.y,w.y,a.y),w.x*w.y*4.,far);
      float r=hh(id+floor(k*97.)+bN.xz*7.), lit=mix(step(.80,r),.2,far);
      vec3 rf=reflect(view,bN);float up=clamp(rf.y*1.6,0.,1.);
      vec3 gl=mix(vec3(.62,.36,.30),vec3(.13,.19,.31),smoothstep(-.1,.7,up));
      float sg=pow(max(dot(rf,${sunG}),0.),18.);
      float fr=.35+.65*pow(1.-abs(dot(view,bN)),2.);
      diffuseColor.rgb*=1.-.18*band(f.y,.5,.0)*step(f.y,.07)*(1.-far);
      diffuseColor.rgb*=mix(.62,1.,smoothstep(0.,40.,v));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.07,.10),win*.92);
      totalEmissiveRadiance+=win*(gl*fr*.55+vec3(1.,.62,.3)*sg*1.3+lit*mix(vec3(1.,.62,.28),vec3(1.,.82,.58),hh(id.yx))*.55);
      float shop=(1.-smoothstep(4.4,4.7,bW.y))*step(.5,bW.y);
      if(shop>0.){float si=floor(u/7.);float sf=band(fract(u/7.),.44,.02);
        totalEmissiveRadiance+=shop*sf*mix(vec3(.9,.5,.24),vec3(.25,.72,.66),step(.6,hh(vec2(si,k))))*.55;}
    } else { vec2 e=bS.xz*.5-abs(bL.xz);float rim=1.-smoothstep(.6,.75,min(e.x,e.y));diffuseColor.rgb*=mix(.62,1.15,rim); }`);
};
const matG = new T.MeshLambertMaterial({ color: 0xffffff });
matG.onBeforeCompile = s => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gW;').replace('#include <begin_vertex>', '#include <begin_vertex>\ngW=(modelMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 gW;').replace('#include <color_fragment>', `
    vec2 m=mod(gW.xz,${P}.)-${P / 2}., a=abs(m);float aa=clamp(fwidth(gW.x)+fwidth(gW.z),.02,2.);
    float rx=1.-smoothstep(7.5-aa*.5,7.5+aa*.5,a.x), rz=1.-smoothstep(7.5-aa*.5,7.5+aa*.5,a.y);
    float road=max(rx,rz);
    float tile=step(.06,fract(gW.x/2.))*step(.06,fract(gW.z/2.));
    vec3 c=mix(vec3(.36,.33,.33)*mix(1.,mix(.85,1.,tile),1.-min(aa,1.)),vec3(.085,.09,.105),road);
    float nx=rx*(1.-rz), nz=rz*(1.-rx), vis=1.-smoothstep(.3,1.6,aa);
    float mid=nx*(1.-smoothstep(.1,.22,abs(a.x-.28)))+nz*(1.-smoothstep(.1,.22,abs(a.y-.28)));
    float dash=nx*(1.-smoothstep(.1,.2,abs(a.x-3.8)))*step(.5,fract(gW.z/7.))+nz*(1.-smoothstep(.1,.2,abs(a.y-3.8)))*step(.5,fract(gW.x/7.));
    float zeb=nx*step(8.6,a.y)*step(a.y,12.)*step(.5,fract(gW.x/1.5))+nz*step(8.6,a.x)*step(a.x,12.)*step(.5,fract(gW.z/1.5));
    c=mix(c,vec3(.75,.5,.16),mid*vis*.8);c=mix(c,vec3(.7),max(dash,zeb)*vis*.75);
    diffuseColor.rgb*=c;`);
};
const ground = new T.Mesh(new T.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), matG); ground.receiveShadow = true; scene.add(ground);

const PAL = [0xc98f73, 0xb7765c, 0xd8b796, 0x8e8794, 0x6f7f8c, 0xe0cdb2, 0x9c6a60, 0x5f7f82, 0xa99a8f];
const cells = new Map();
// Квартал полностью определяется своими координатами, поэтому город бесконечный и всегда одинаковый.
function cell(i, j) {
  const key = i + ',' + j; let c = cells.get(key); if (c) return c;
  c = { i, j, b: [], tr: [], tank: [], ac: [], ant: [], sp: [], park: false }; cells.set(key, c);
  const X = i * P, Z = j * P, r = k => hash(i, j, k), start = !i && !j;
  const down = .5 + .5 * Math.sin(i * .55 + 1.3) * Math.cos(j * .47 + .4);   // плотность высоток
  const tower = (x, z, hx, hz, h, k) => {
    const col = PAL[Math.floor(r(k + 50) * PAL.length)], put = (hx, hz, y0, y1) => c.b.push({ x, z, hx, hz, y0, y1, col });
    let y = h * (.5 + r(k + 1) * .25), n = h > 85 && Math.min(hx, hz) > 12 ? (r(k + 2) > .5 ? 2 : 1) : 0;
    if (!n || start) { put(hx, hz, 0, h); }
    else { put(hx, hz, 0, y); let ax = hx, az = hz; for (let q = 0; q < n; q++) { ax *= .76; az *= .76; const y2 = q === n - 1 ? h : (y + h) / 2; put(ax, az, y, y2); y = y2; } hx = ax; hz = az; }
    if (start) return;
    if (h < 110 && r(k + 3) > .35) c.tank.push([x + hx * .45, h, z - hz * .4]);
    for (let q = 0; q < 3; q++) c.ac.push([x + (r(k + 10 + q) - .5) * hx * 1.3, h, z + (r(k + 20 + q) - .5) * hz * 1.3, 1 + r(k + 30 + q)]);
    if (h > 130) c.ant.push([x, h, z, 14 + r(k + 4) * 22]);
  };
  const H = k => 34 + r(k) * 46 + down * (26 + r(k + 5) * 62);
  if (start) tower(X, Z, 24, 24, 118, 1);
  else if (r(0) < .1 || (!i && j === 1)) { // перед стартовой крышей всегда парк: есть куда прыгнуть
    c.park = true;
    for (let q = 0; q < 24; q++) c.tr.push([X + (r(100 + q) - .5) * 54, Z + (r(200 + q) - .5) * 54, 1.1 + r(300 + q) * .8]);
  } else if (r(0) < .36) tower(X, Z, HS - r(6) * 7, HS - r(7) * 7, H(8) + 45 + down * 70, 9);
  else if (r(0) < .64) { const v = r(6) > .5, w = 14.2; for (const s of [-1, 1]) { const k = 400 + s * 90; v ? tower(X + s * 16.5, Z, w, HS, H(k), k) : tower(X, Z + s * 16.5, HS, w, H(k), k); } }
  else for (const a of [-1, 1]) for (const b of [-1, 1]) { const k = 1000 + a * 200 + b * 90; tower(X + a * 16, Z + b * 16, 14.6, 14.6, H(k) * (.7 + r(k + 7) * .6), k); }
  for (let q = 0; q < 4; q++) if (r(500 + q) > .35) { const o = -24 + q * 16; c.tr.push([X + 33, Z + o, .62], [X + o, Z + 33, .62]); }
  // дуги искр вдоль улиц: повторяют траекторию хорошего маха
  if (r(700) < .5) { const alongX = r(701) > .5, y = 22 + r(702) * 34; for (let q = 0; q < 9; q++) { const t = (q - 4) / 4; const a = t * 36, yy = y + t * t * 17; c.sp.push(alongX ? [X + a, yy, Z + P / 2, key + q] : [X + P / 2, yy, Z + a, key + q]); } }
  return c;
}
const pools = {
  b: new Pool(box(1, 1, 1), matB, 2600, true, true),
  tr: new Pool(merge([[cyl(.16, .28, 3.6, 6), 0x4b332b, 0, 1.8, 0], [ico(2.3), 0xb8703a, 0, 5, 0], [ico(1.7), 0xd08a42, 1.1, 6.1, .5], [ico(1.6), 0x9d5a36, -1, 5.7, -.6]]), matProp, 3400, true),
  tank: new Pool(merge([[cyl(2.1, 2.1, 4, 12), 0x8a5a40, 0, 5, 0], [new T.ConeGeometry(2.4, 1.6, 12), 0x54484c, 0, 7.8, 0], ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [box(.22, 3, .22), 0x40383c, a * 1.3, 1.5, b * 1.3])]), matProp, 700, true),
  ac: new Pool(merge([[box(3, 1.7, 2.2), 0x9a9696, 0, .85, 0], [cyl(.75, .75, .3, 10), 0x3c4148, 0, 1.85, 0]]), matProp, 2200, true),
  ant: new Pool(merge([[cyl(.12, .5, 1, 6), 0x4a4f5a, 0, .5, 0]]), matProp, 300, true),
  antL: new Pool(merge([[ico(.7), 0xff5a3c]]), matGlow, 300),
  lamp: new Pool(merge([[cyl(.09, .13, 7, 5), 0x2d3640, 0, 3.5, 0], [box(2, .12, .2), 0x2d3640, .9, 7, 0]]), matProp, 1300),
  lampL: new Pool(merge([[box(.9, .14, .34), 0xffd9a0, 1.5, 6.88, 0]]), matGlow, 1300),
  sp: new Pool(new T.OctahedronGeometry(.75, 0), new T.MeshBasicMaterial({ color: 0x8dffd9 }), 1500),
};
const taken = new Set(); let live = [], thermals = [], ci = 1e9, cj = 1e9, spDirty = false;
function rebuild(px, pz, force) {
  const i0 = Math.round(px / P), j0 = Math.round(pz / P); if (!force && i0 === ci && j0 === cj) return; ci = i0; cj = j0;
  for (const k in pools) pools[k].begin(); live = []; thermals = [];
  for (let i = i0 - R; i <= i0 + R; i++) for (let j = j0 - R; j <= j0 + R; j++) {
    const c = cell(i, j), near = Math.max(Math.abs(i - i0), Math.abs(j - j0)) <= 4;
    for (const b of c.b) pools.b.add(b.x, (b.y0 + b.y1) / 2, b.z, b.hx * 2, b.y1 - b.y0, b.hz * 2, 0, b.col);
    for (const t of c.tank) pools.tank.add(...t);
    for (const a of c.ant) { pools.ant.add(a[0], a[1], a[2], 1, a[3], 1); pools.antL.add(a[0], a[1] + a[3], a[2]); }
    if (c.park) thermals.push(c);
    if (!near) continue;
    for (const t of c.tr) pools.tr.add(t[0], 0, t[1], t[2], t[2], t[2], t[0] * 7);
    for (const a of c.ac) pools.ac.add(a[0], a[1], a[2], a[3], a[3], a[3], a[3] > 1.5 ? 1.57 : 0);
    for (const o of [-20, 12]) { const x = i * P + 34.6, z = j * P + o; pools.lamp.add(x, 0, z); pools.lampL.add(x, 0, z); pools.lamp.add(i * P + o, 0, j * P + 34.6, 1, 1, 1, -1.57); pools.lampL.add(i * P + o, 0, j * P + 34.6, 1, 1, 1, -1.57); }
    for (const s of c.sp) if (!taken.has(s[3])) { live.push(s); pools.sp.add(s[0], s[1], s[2], 1, 1.4, 1); }
  }
  for (const k in pools) pools[k].end();
  if (cells.size > 3000) cells.clear();
}
// коробки рядом с точкой
function near(x, z, r, out) {
  out.length = 0; const a = Math.round((x - r) / P), b = Math.round((x + r) / P), c = Math.round((z - r) / P), d = Math.round((z + r) / P);
  for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const q of cell(i, j).b) out.push(q); return out;
}
// луч против коробок: доля пути до первого попадания или 1
function ray(o, e, list, pad = 0) {
  let best = 1; const dx = e.x - o.x || 1e-9, dy = e.y - o.y || 1e-9, dz = e.z - o.z || 1e-9;
  for (const b of list) {
    let a0 = (b.x - b.hx - pad - o.x) / dx, a1 = (b.x + b.hx + pad - o.x) / dx; if (a0 > a1) [a0, a1] = [a1, a0];
    let b0 = (b.y0 - o.y) / dy, b1 = (b.y1 + pad - o.y) / dy; if (b0 > b1) [b0, b1] = [b1, b0];
    let c0 = (b.z - b.hz - pad - o.z) / dz, c1 = (b.z + b.hz + pad - o.z) / dz; if (c0 > c1) [c0, c1] = [c1, c0];
    const t0 = Math.max(a0, b0, c0), t1 = Math.min(a1, b1, c1); if (t0 <= t1 && t0 > 0 && t0 < best) best = t0;
  } return best;
}

// машины
const carGeo = merge([[box(1.9, .7, 4.4), 0xffffff, 0, .75, 0], [box(1.6, .6, 2.3), 0x1d2630, 0, 1.35, -.2]]);
const cars = new Pool(carGeo, matProp, 260, true, true), carL = new Pool(merge([[box(1.5, .16, .08), 0xfff0c8, 0, .85, 2.22], [box(1.6, .16, .08), 0xff3a22, 0, .85, -2.22]]), matGlow, 260);
const CC = [0xf0c65a, 0xe9e2d6, 0x37505c, 0xb95544, 0x8898a0, 0xf0c65a];
function traffic(t, px, pz) {
  cars.begin(); carL.begin(); const span = P * 7, i0 = Math.floor(px / P), j0 = Math.floor(pz / P);
  for (let r = -3; r <= 3; r++) for (let ax = 0; ax < 2; ax++) for (let n = 0; n < 9; n++) {
    const line = (ax ? j0 : i0) + r, h = hash(line, n, 40 + ax), dir = n % 2 ? 1 : -1, sp = dir * (9 + h * 6), c = ax ? px : pz;
    let q = h * 3777 + n * 65 + sp * t; q = c + ((((q - c) % span) + span) % span) - span / 2;
    const o = (line + .5) * P - dir * (ax ? -1 : 1) * (h > .5 ? 2 : 5.4), x = ax ? q : o, z = ax ? o : q, ry = ax ? dir * Math.PI / 2 : dir > 0 ? 0 : Math.PI;
    cars.add(x, 0, z, 1, 1, 1, ry, CC[Math.floor(h * 60) % 6]); carL.add(x, 0, z, 1, 1, 1, ry);
  }
  cars.end(); carL.end();
}

// ---------- герой ----------
const hero = new T.Group(), spin = new T.Group(), hips = new T.Group(); hero.add(spin); spin.add(hips); scene.add(hero);
const mat = (c, e = 0) => new T.MeshStandardMaterial({ color: c, roughness: .65, emissive: e });
const M = { suit: mat(0x17505a), dark: mat(0x0d2a33), coat: mat(0xf3e8d2), coral: mat(0xff6b4a, 0x3a0d04), visor: new T.MeshStandardMaterial({ color: 0x0a1418, roughness: .15, emissive: 0x2a8f78 }), mint: new T.MeshBasicMaterial({ color: 0x8dffd9 }) };
const part = (par, g, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; par.add(o); return o; };
const cap = (r, l) => new T.CapsuleGeometry(r, l, 5, 12);
const J = {}; const joint = (n, par, x, y, z) => { const g = new T.Group(); g.position.set(x, y, z); par.add(g); return J[n] = g; };
part(hips, cap(.135, .1), M.suit, 0, 0, 0, 1.1, 1, .85);
joint('torso', hips, 0, .1, 0);
part(J.torso, cap(.15, .2), M.coat, 0, .22, 0, 1.12, 1, .82); part(J.torso, cap(.16, .06), M.coat, 0, .37, 0, 1.3, .9, .86);
part(J.torso, box(.33, .05, .28), M.coral, 0, .1, 0); part(J.torso, box(.22, .28, .12), M.dark, 0, .3, -.17); part(J.torso, box(.03, .22, .02), M.mint, 0, .3, -.235);
joint('head', J.torso, 0, .55, 0);
part(J.head, new T.SphereGeometry(.135, 20, 16), M.suit, 0, .12, 0, .95, 1.12, 1.05); part(J.head, new T.SphereGeometry(.12, 18, 12), M.visor, 0, .125, .045, .96, .55, .9);
for (const s of [-1, 1]) { const f = part(J.head, new T.ConeGeometry(.04, .24, 4), M.coral, s * .115, .2, -.1, .5, 1, 1); f.rotation.set(-1.1, 0, -s * .25); }
for (const [n, s] of [['L', 1], ['R', -1]]) {
  const a = joint(n + 'a', J.torso, s * .235, .4, 0); part(a, new T.SphereGeometry(.085, 12, 10), M.coat, 0, 0, 0); part(a, cap(.06, .2), M.coat, 0, -.15, 0);
  const e = joint(n + 'e', a, 0, -.3, 0); part(e, cap(.05, .19), M.suit, 0, -.13, 0); part(e, cyl(.068, .06, .12, 10), M.coral, 0, -.2, 0); part(e, new T.SphereGeometry(.058, 10, 8), M.dark, 0, -.3, 0);
  const l = joint(n + 'l', hips, s * .095, -.06, 0); part(l, cap(.082, .28), M.suit, 0, -.21, 0);
  const k = joint(n + 'k', l, 0, -.44, 0); part(k, cap(.062, .27), M.suit, 0, -.18, 0); part(k, cyl(.08, .07, .2, 10), M.coat, 0, -.3, 0); part(k, box(.105, .08, .25), M.dark, 0, -.43, .05);
}
// крылья-серпы, как у стрижа
const wingM = new T.MeshStandardMaterial({ color: 0xff7d57, side: T.DoubleSide, roughness: .8, emissive: 0x4a1405 }), wings = [];
for (const s of [-1, 1]) { const sh = new T.Shape(); sh.moveTo(0, .28); sh.quadraticCurveTo(.8, .5, 1.75, -.35); sh.quadraticCurveTo(.8, -.02, .1, -.55); sh.lineTo(0, .28); const w = new T.Mesh(new T.ShapeGeometry(sh, 14), wingM); w.castShadow = true; w.position.set(s * .1, .3, -.12); w.scale.set(.001, 1, 1); w.userData.s = s; J.torso.add(w); wings.push(w); }
// шарф: цепочка с простой физикой
const SN = 11, sc = Array.from({ length: SN }, () => V()), scO = Array.from({ length: SN }, () => V());
const scG = new T.BufferGeometry(); scG.setAttribute('position', new T.BufferAttribute(new Float32Array(SN * 6), 3)); scG.setAttribute('normal', new T.BufferAttribute(new Float32Array(SN * 6).fill(.577), 3));
scG.setIndex(Array.from({ length: SN - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
const scarf = new T.Mesh(scG, new T.MeshLambertMaterial({ color: 0xff6b4a, side: T.DoubleSide, emissive: 0x501404 })); scarf.frustumCulled = false; scarf.castShadow = true; scene.add(scarf);
// тросы
const ropeG = cyl(1, 1, 1, 6).translate(0, .5, 0);
const mkRope = () => { const g = new T.Group(); g.add(new T.Mesh(ropeG, new T.MeshBasicMaterial({ color: 0xd8fff2, transparent: true })), new T.Mesh(ropeG, new T.MeshBasicMaterial({ color: 0x5dffc8, transparent: true, opacity: .3, blending: T.AdditiveBlending, depthWrite: false }))); g.visible = false; scene.add(g); return { g, a: V(), h: null, grow: 1, fade: 0, on: false }; };
const ropes = [mkRope(), mkRope()];
function shoot(r, hand, at) { r.on = true; r.a.copy(at); r.h = hand; r.grow = 0; r.fade = 1; }
const cut = () => ropes.forEach(r => r.on = false);
const _a = V(), _b = V(), _d = V();
function drawRopes(dt) {
  for (const r of ropes) {
    if (!r.on) { r.fade -= dt * 4; r.a.y -= dt * 12; } r.grow = Math.min(1, r.grow + dt * 9); r.g.visible = r.fade > 0 && !!r.h; if (!r.g.visible) continue;
    r.h.getWorldPosition(_a); _a.addScaledVector(_b.set(0, -1, 0).applyQuaternion(r.h.getWorldQuaternion(_q)), .3); _d.subVectors(r.a, _a); const l = Math.max(.01, _d.length());
    r.g.position.copy(_a); r.g.quaternion.setFromUnitVectors(UP, _d.divideScalar(l)); const k = 1 + cam.position.distanceTo(_a) * .02;
    r.g.children[0].scale.set(.017 * k, l * r.grow, .017 * k); r.g.children[1].scale.set(.08 * k, l * r.grow, .08 * k); r.g.children[0].material.opacity = r.fade; r.g.children[1].material.opacity = r.fade * .3;
  }
}
// Позы, радианы: корпус x, корпус z, голова x, [рука x, рука z, локоть] ×2 (Л, П), [бедро x, бедро z, колено] ×2.
const D = Math.PI / 180, pose = a => a.map(v => v * D);
const PS = {
  idle: pose([4, 0, 0, 8, 12, -14, 8, 12, -14, -4, 5, 6, 4, 5, 6]),
  perch: pose([38, 0, -30, -30, 14, -30, 14, 38, -34, -104, 20, 118, -96, 22, 128]),
  crouch: pose([42, 0, -30, 40, 20, -40, 40, 20, -40, -82, 12, 108, -70, 12, 112]),
  fall: pose([12, 0, -12, -34, 74, -26, -14, 86, -30, -52, 12, 74, -8, 14, 48]),
  rise: pose([-8, 0, -6, 34, 36, -20, -150, 14, -12, 14, 6, 26, -44, 6, 82]),
  dive: pose([4, 0, -24, 22, 14, -4, 22, 14, -4, 6, 3, 6, 10, 3, 14]),
  glide: pose([-6, 0, -40, 0, 84, 0, 0, 84, 0, 8, 9, 4, 8, 9, 4]),
  swingD: pose([10, 0, -20, 30, 42, -34, -172, 4, -8, 34, 6, 44, 8, 6, 72]),
  swingU: pose([-14, 0, 8, 10, 62, -22, -176, 4, -4, -70, 8, 14, -48, 8, 34]),
  zip: pose([18, 0, -40, -158, 8, -12, -158, 8, -12, 26, 8, 40, 40, 8, 66]),
  tuck: pose([52, 0, 26, -70, 10, -74, -70, 10, -74, -118, 6, 126, -112, 6, 122]),
  star: pose([-14, 0, -8, -30, 112, 0, -30, 112, 0, -18, 38, 6, 20, 38, 10]),
};
const cur = PS.perch.slice(), KEY = [['La', 'Le', 1], ['Ra', 'Re', -1]], KL = [['Ll', 'Lk', 1], ['Rl', 'Rk', -1]];
function applyPose(t, k, flip) {
  for (let i = 0; i < 15; i++) { let j = i; if (flip && i > 2) j = i < 9 ? (i < 6 ? i + 3 : i - 3) : (i < 12 ? i + 3 : i - 3); cur[i] += (t[j] - cur[i]) * k; }
  J.torso.rotation.set(cur[0], 0, cur[1]); J.head.rotation.x = cur[2];
  KEY.forEach(([a, e, s], n) => { J[a].rotation.set(cur[3 + n * 3], 0, s * cur[4 + n * 3]); J[e].rotation.x = cur[5 + n * 3]; });
  KL.forEach(([a, e, s], n) => { J[a].rotation.set(cur[9 + n * 3], 0, s * cur[10 + n * 3]); J[e].rotation.x = cur[11 + n * 3]; });
}

// ---------- звук ----------
let AC, wind, windF, master;
function audio() {
  if (AC) { AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = save.snd ? .8 : 0; master.connect(AC.destination);
    const b = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = AC.createBufferSource(); s.buffer = b; s.loop = true; windF = AC.createBiquadFilter(); windF.type = 'bandpass'; windF.Q.value = .6; wind = AC.createGain(); wind.gain.value = 0; s.connect(windF).connect(wind).connect(master); s.start(); audio.noise = b; music();
  } catch { AC = null; }
}
function tone(f, f2, dur, vol, type = 'sine', at = 0) { if (!AC) return; const t = AC.currentTime + at, o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(.02, dur / 4)); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + .02); }
function whoosh(f, f2, dur, vol) { if (!AC) return; const t = AC.currentTime, s = AC.createBufferSource(), q = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = audio.noise; q.type = 'bandpass'; q.Q.value = 1.4; q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(q).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur); }
// тихая музыка: случайные ноты поверх четырёх аккордов, гуще на скорости
const CH = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 69], [43, 50, 59, 62, 66], [45, 52, 57, 64, 71]]; let beat = 0;
function music() { setInterval(() => { if (!AC || mode !== 'play' || AC.state !== 'running') return; const c = CH[(beat >> 4) % 4], hz = m => 440 * 2 ** ((m - 69) / 12); if (beat % 16 === 0) c.slice(0, 3).forEach(m => tone(hz(m), hz(m), 4.6, .035, 'triangle')); if (Math.random() < clamp(pl.v.length() / 70, .15, .85)) tone(hz(c[Math.floor(Math.random() * 5)] + 12), hz(c[0] + 12) * .999 + 1, .001 + .5, .02, 'sine'); beat++; }, 260); }

// ---------- ввод ----------
const inp = { x: 0, y: 0, main: false, dive: false }, press = {}; // press: одноразовые нажатия
const held = {}, src = { main: new Set(), dive: new Set() };
let mode = 'title', yaw = 0, pitch = .12, lookT = 9, usePad = false;
const KM = { Space: 'main', ShiftLeft: 'dive', ShiftRight: 'dive', KeyC: 'dive', KeyQ: 'zip', KeyE: 'point', KeyF: 'wing', KeyR: 'trick' };
const down = (k, s) => { if (src[k]) { src[k].add(s); } press[k] = true; }, upK = (k, s) => src[k]?.delete(s);
addEventListener('keydown', e => {
  if (mode === 'play' && (KM[e.code] || e.code.startsWith('Arrow'))) e.preventDefault(); if (e.repeat) return; held[e.code] = true;
  if (e.code === 'Escape' || e.code === 'KeyP') { mode === 'play' ? pause() : mode === 'pause' && resume(); return; }
  if (mode === 'play' && KM[e.code]) down(KM[e.code], e.code);
});
addEventListener('keyup', e => { held[e.code] = false; if (KM[e.code]) upK(KM[e.code], e.code); });
const release = () => { for (const k in held) held[k] = false; src.main.clear(); src.dive.clear(); stick.id = null; stick.x = stick.y = 0; look.id = null; document.querySelectorAll('#touch .on').forEach(b => b.classList.remove('on')); };
const stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 }, look = { id: null, x: 0, y: 0 };
addEventListener('blur', release);
const turn = (dx, dy, k) => { yaw -= dx * k * save.sens; pitch = clamp(pitch + dy * k * save.sens, -.9, 1.15); lookT = 0; };
const cv = $('c'); let locked = false, locking = false;
document.addEventListener('pointerlockchange', () => { const was = locked; locked = document.pointerLockElement === cv; if (was && !locked && mode === 'play') pause(); });
function lock() { if (isTouch || !cv.requestPointerLock) return; try { const p = cv.requestPointerLock(); p?.catch?.(() => { }); } catch { } }
cv.addEventListener('pointerdown', e => {
  if (mode !== 'play') return;
  if (e.pointerType === 'touch') {
    if (e.clientX < innerWidth * .42 && stick.id === null) { stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; const s = $('stick'); s.style.left = e.clientX - 58 + 'px'; s.style.top = e.clientY - 58 + 'px'; s.style.bottom = 'auto'; }
    else if (look.id === null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; } return;
  }
  if (!locked) lock(); if (e.button === 0) down('main', 'mouse'); if (e.button === 2) down('dive', 'mouse2');
});
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointermove', e => {
  if (mode !== 'play') return;
  if (e.pointerType === 'touch') {
    if (e.pointerId === stick.id) { let x = (e.clientX - stick.ox) / 50, y = (e.clientY - stick.oy) / 50; const l = Math.max(1, Math.hypot(x, y)); stick.x = x / l; stick.y = -y / l; $('stick').firstElementChild.style.transform = `translate(${stick.x * 38}px,${-stick.y * 38}px)`; }
    if (e.pointerId === look.id) { turn(e.clientX - look.x, e.clientY - look.y, .006); look.x = e.clientX; look.y = e.clientY; }
  } else if (locked || e.target === cv) turn(clamp(e.movementX, -150, 150), clamp(e.movementY, -150, 150), locked ? .0023 : .0045);
});
const endP = e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $('stick').firstElementChild.style.transform = ''; } if (e.pointerId === look.id) look.id = null; if (e.pointerType !== 'touch') { if (e.button === 0) upK('main', 'mouse'); if (e.button === 2) upK('dive', 'mouse2'); } };
addEventListener('pointerup', endP); addEventListener('pointercancel', endP);
document.querySelectorAll('#touch button').forEach(b => {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { } b.classList.add('on'); down(k, 't'); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { b.classList.remove('on'); upK(k, 't'); });
});
const pb = {}; const PADK = { 0: 'main', 7: 'main', 6: 'dive', 1: 'dive', 2: 'trick', 3: 'wing', 4: 'zip', 5: 'point' };
function readInput(dt) {
  let x = (held.KeyD || held.ArrowRight ? 1 : 0) - (held.KeyA || held.ArrowLeft ? 1 : 0), y = (held.KeyW || held.ArrowUp ? 1 : 0) - (held.KeyS || held.ArrowDown ? 1 : 0);
  x += stick.x; y += stick.y;
  let g; try { g = [...navigator.getGamepads()].find(p => p && p.connected); } catch { }
  if (g) {
    const dz = v => Math.abs(v) < .16 ? 0 : v; x += dz(g.axes[0]); y -= dz(g.axes[1]); const lx = dz(g.axes[2] || 0), ly = dz(g.axes[3] || 0); if (lx || ly) turn(lx * dt, ly * dt * .7, 2.8);
    for (const b in PADK) { const on = !!g.buttons[b] && g.buttons[b].value > .3; if (on && !pb[b]) { usePad = true; if (mode === 'play') down(PADK[b], 'p' + b); } if (!on && pb[b]) upK(PADK[b], 'p' + b); pb[b] = on; }
    const st = !!g.buttons[9]?.pressed; if (st && !pb.st) mode === 'play' ? pause() : mode === 'pause' ? resume() : begin(); pb.st = st;
  }
  const l = Math.max(1, Math.hypot(x, y)); inp.x = x / l; inp.y = y / l; inp.main = src.main.size > 0; inp.dive = src.dive.size > 0;
}

// ---------- физика ----------
const pl = { p: V(0, 119, 23.2), v: V(), st: 'ground', t: 0, face: V(0, 0, 1), n: V(), piv: V(), L: 0, Lt: 0, side: 1, hand: 'R', zips: 2, coy: 0, re: 0, loop: 0, tgt: V(), trick: 0, trickD: 1, ax: V(1, 0, 0), wing: false, run: 0, charge: 0, perch: true, pend: 0, land: 0, maxA: 0 };
const G = 24, EXT = .55, FT = 1; // FT: от центра до ступней
const list = [], dir = V(), tmp = V(), tmp2 = V();
const fwd = o => o.set(Math.sin(yaw), 0, Math.cos(yaw));
const maxV = () => 62 + save.up[0] * 7;
function wish(o) { const s = Math.sin(yaw), c = Math.cos(yaw); return o.set(s * inp.y - c * inp.x, 0, c * inp.y + s * inp.x); }
function set(st) { pl.st = st; pl.t = 0; if (st !== 'glide') pl.wing = false; if (st !== 'ground') pl.perch = false; }

function findAnchor() {
  const p = pl.p, hv = Math.hypot(pl.v.x, pl.v.z); wish(dir);
  if (dir.lengthSq() < .1) hv > 6 ? dir.set(pl.v.x, 0, pl.v.z) : fwd(dir); dir.normalize();
  const ahead = clamp(20 + hv * .32, 22, 42), up = clamp(30 + hv * .35, 30, 52); let best = null, bs = 1e9; near(p.x, p.z, 110, list);
  for (const b of list) {
    if (b.y1 < p.y + 7) continue;
    const x = clamp(p.x + dir.x * ahead, b.x - b.hx, b.x + b.hx), z = clamp(p.z + dir.z * ahead, b.z - b.hz, b.z + b.hz), y = Math.min(b.y1 - .3, p.y + up); if (y < b.y0) continue;
    const rx = x - p.x, rz = z - p.z, f = rx * dir.x + rz * dir.z, s = rz * dir.x - rx * dir.z; if (f < 5 || Math.hypot(rx, rz) > 85) continue;
    // Здание прямо по курсу хуже бокового: через него не пролететь.
    let q = Math.abs(f - ahead) * 1.1 + Math.abs(s) * .8 + (p.y + up - y) * 1.1 + (Math.sign(s) === pl.side ? 0 : 9) + (Math.abs(s) < 3 ? 26 : 0);
    if (q < bs) { bs = q; best = { x, y, z, f, s }; }
  } return best;
}
function attach() {
  const a = findAnchor(); if (!a) return false; const p = pl.p, right = tmp.set(-dir.z, 0, dir.x);
  // Точка вращения почти в плоскости полёта: трос виден на стене, но в стену не тянет.
  const lat = clamp(a.s * .16, -5, 5), py = Math.max(a.y, p.y + 10);
  pl.piv.copy(p).addScaledVector(dir, clamp(a.f, 10, 42)).addScaledVector(right, lat); pl.piv.y = py;
  pl.L = pl.piv.distanceTo(p); pl.Lt = clamp(Math.min(pl.L, py - 5.5), 9, 90);
  pl.hand = a.s > 0 ? 'R' : 'L'; pl.side = -Math.sign(a.s) || 1; pl.loop = 0; pl.zips = 2 + save.up[2]; pl.trick = 0;
  set('swing'); shoot(ropes[0], J[pl.hand + 'e'], tmp2.set(a.x, a.y, a.z)); whoosh(900, 3800, .2, .3); tone(700, 1500, .09, .05, 'triangle'); return true;
}
function letGo(auto) {
  const hi = clamp(1.6 - pl.p.y / 100, 0, 1); // выше крыш импульс вверх слабеет, чтобы полёт оставался между домами
  const sp = pl.v.length(), r = pl.v.y / Math.max(1, sp), h = tmp.set(pl.v.x, 0, pl.v.z).normalize();
  if (!auto && r > .4 && r < .88 && sp > 20 && pl.t > .45) { pl.v.addScaledVector(h, 7); pl.v.y += 4.5 * hi; flow('Точный отпуск', 60); tone(880, 1320, .22, .07); shake = .25; tut('perfect'); }
  else if (r > .1) { pl.v.addScaledVector(h, 2.5); pl.v.y += 2.5 * hi; }
  cut(); set('air'); pl.re = .22; whoosh(2200, 600, .28, .2);
}
function jump(k) { pl.v.y = 13 + k * 26 * (1 + save.up[3] * .2); wish(tmp); if (tmp.lengthSq() < .1 && pl.perch) tmp.copy(pl.face); pl.v.addScaledVector(tmp, 6 + k * 6); set('air'); pl.re = .22; whoosh(400, 1200, .25, .25); if (k > .5) tone(160, 520, .3, .1, 'triangle'); }
function doTrick() {
  if (pl.trick > 0) return; const N = ['Сальто вперёд', 'Сальто назад', 'Бочка', 'Винт']; let k = Math.abs(inp.x) > .5 ? 2 : inp.y < -.3 ? 1 : inp.y > .3 ? 0 : 3;
  pl.trick = 1; pl.kind = k; pl.ax.set(k < 2 ? 1 : 0, k === 3 ? 1 : 0, k === 2 ? 1 : 0); pl.trickD = k === 1 ? -1 : k === 2 ? Math.sign(inp.x) : 1; flow(N[k], 40); whoosh(700, 1600, .3, .16); tut('trick');
}
let zipT = null;
function zipDash() {
  if (pl.zips <= 0) { toast('Рывок вернётся после маха'); return; } pl.zips--; wish(tmp); if (tmp.lengthSq() < .1) fwd(tmp); tmp.normalize();
  const s = Math.max(Math.hypot(pl.v.x, pl.v.z) + 9, 36); pl.v.set(tmp.x * s, Math.max(pl.v.y * .3, 5), tmp.z * s); cut(); set('air'); pl.dash = .38; pl.re = .15;
  for (const [n, h] of [[0, 'Le'], [1, 'Re']]) shoot(ropes[n], J[h], tmp2.copy(pl.p).addScaledVector(tmp, 34).add(_a.set(-tmp.z, .25, tmp.x).multiplyScalar(n ? 7 : -7))); setTimeout(cut, 190); whoosh(500, 3000, .35, .4);
}
function collide() {
  const p = pl.p, v = pl.v; let fl = false, wall = false; near(p.x, p.z, 3, list);
  for (const b of list) {
    const px = b.hx + EXT - Math.abs(p.x - b.x), pz = b.hz + EXT - Math.abs(p.z - b.z); if (px <= 0 || pz <= 0) continue;
    const top = b.y1 + FT - p.y, bot = p.y - (b.y0 - .8); if (top <= 0 || bot <= 0) continue;
    if (top < 1.3 || (top < px && top < pz)) { p.y += top; if (v.y <= 0.01) fl = true; }
    else if (px < pz) { const s = Math.sign(p.x - b.x) || 1; p.x += s * px; pl.n.set(s, 0, 0); wall = b; } else { const s = Math.sign(p.z - b.z) || 1; p.z += s * pz; pl.n.set(0, 0, s); wall = b; }
  }
  if (p.y < FT) { p.y = FT; fl = true; } return [fl, wall];
}
const grounded = () => { near(pl.p.x, pl.p.z, 3, list); if (pl.p.y < FT + .15) return true; for (const b of list) if (Math.abs(pl.p.x - b.x) < b.hx + EXT && Math.abs(pl.p.z - b.z) < b.hz + EXT && Math.abs(pl.p.y - FT - b.y1) < .3) return true; return false; };

function step(dt) {
  const { p, v } = pl; pl.t += dt; pl.re -= dt; pl.dash = Math.max(0, (pl.dash || 0) - dt); pl.pend -= dt; if (press.main) pl.pend = .16;
  const w = wish(V()), wl = w.length(), hs = Math.hypot(v.x, v.z);
  if (press.point && zipT && pl.st !== 'zip') { cut(); pl.tgt.copy(zipT); set('zip'); shoot(ropes[0], J.Le, zipT); shoot(ropes[1], J.Re, zipT); whoosh(800, 3200, .3, .35); pl.launch = false; }
  if (press.wing && !['ground', 'zip'].includes(pl.st)) { if (pl.st === 'glide') set('air'); else { cut(); set('glide'); pl.wing = true; whoosh(300, 900, .4, .3); tut('wing'); } }
  if (press.zip && pl.st !== 'zip' && pl.st !== 'wall') zipDash();
  if (press.trick && (pl.st === 'air' || pl.st === 'glide')) doTrick();
  if (pl.trick > 0) pl.trick = Math.max(0, pl.trick - dt / .62);
  switch (pl.st) {
    case 'ground': {
      if (inp.dive) { pl.charge = Math.min(1, pl.charge + dt * 1.5); if (press.main) { jump(pl.charge); pl.charge = 0; break; } }
      else if (pl.charge > .25) { jump(pl.charge); pl.charge = 0; break; } else pl.charge = 0;
      if (press.main || pl.pend > 0) { pl.pend = 0; jump(0); break; }
      if (wl > .15) pl.perch = false;
      const tgt = inp.dive ? 0 : 17, k = damp(hs > 20 ? 1.6 : 9, dt); v.x += (w.x * tgt - v.x) * k; v.z += (w.z * tgt - v.z) * k; v.y = 0;
      pl.run += hs * dt; if (!grounded()) { set('air'); pl.v.y = 2.5; pl.re = .1; } break;
    }
    case 'air': {
      const dv = inp.dive; if (!pl.dash) v.y -= G * (dv ? 1.75 : v.y > 0 ? .95 : 1) * dt; if (dv && v.y < -25) tut('dive');
      v.x += w.x * 15 * dt; v.z += w.z * 15 * dt; const cap2 = maxV(); if (hs > cap2) { v.x *= 1 - .9 * dt; v.z *= 1 - .9 * dt; } v.y = Math.max(v.y, dv ? -82 : -56);
      if ((press.main || inp.main) && pl.re <= 0 && (press.main || v.y < 6)) { if (!attach() && press.main) { if (!pl.noA || time - pl.noA > 4) toast('Трос не за что зацепить: спустись ниже крыш'); pl.noA = time; } } break;
    }
    case 'swing': {
      if (!inp.main) { letGo(false); break; }
      if (pl.L > pl.Lt) pl.L = Math.max(pl.Lt, pl.L - 30 * dt); const sp = v.length();
      if (inp.dive && !pl.loop && sp > 30 && v.y > 0 && pl.piv.y - pl.L > 4) { pl.loop = 1; pl.la = 0; pl.Lt = Math.min(pl.Lt, 16); }
      const st = (Math.abs(inp.x) > .1 && !pl.loop) ? -inp.x * 1.15 * dt : 0; if (st) { v.applyAxisAngle(UP, st); tmp.subVectors(pl.piv, p).applyAxisAngle(UP, st); pl.piv.copy(p).add(tmp); }
      v.y -= G * 1.12 * dt;
      if (sp > 1) { const cap2 = maxV(), push = pl.loop ? (sp < 36 ? 46 : 0) : (v.y < 4 ? 13 : 2) * clamp((cap2 - sp) / 18, 0, 1) * clamp(1.5 - p.y / 100, .1, 1); v.addScaledVector(v, push * dt / sp); if (sp > cap2) v.multiplyScalar(1 - .5 * dt); }
      p.addScaledVector(v, dt); const rel = tmp.subVectors(p, pl.piv), d = rel.length();
      if (d > pl.L) { rel.divideScalar(d); p.copy(pl.piv).addScaledVector(rel, pl.L); const s0 = v.length(), o = v.dot(rel); if (o > 0) { v.addScaledVector(rel, -o); const s1 = v.length(); if (s1 < 2) v.addScaledVector(dir, 6); else v.multiplyScalar(Math.min(s0 / s1, 1 + 14 * dt + (pl.t < .5 ? .12 : 0))); } }
      if (pl.loop) { pl.la += v.length() / pl.L * dt; if (pl.la > Math.PI * 1.9) { flow('Мёртвая петля', 150); tut('loop'); pl.loop = 0; pl.la = 0; if (!inp.dive) { letGo(true); } } }
      else { const cosU = (pl.piv.y - p.y) / pl.L; if ((v.y > 0 && cosU < .16 && pl.t > .3) || (pl.t > .7 && v.length() < 7)) letGo(true); } tut('swing'); break;
    }
    case 'glide': {
      const sp = Math.max(v.length(), 10); let vyaw = Math.atan2(v.x, v.z), vp = Math.asin(clamp(v.y / sp, -1, 1));
      const ty = yaw - inp.x * .75; vyaw += clamp(wrapA(ty - vyaw), -1, 1) * 1.9 * dt; const tp = clamp(-.12 - inp.y * .42 - (pitch - .12) * .45 - (inp.dive ? .75 : 0), -1.15, .6); vp += (tp - vp) * damp(2.4, dt);
      let ns = sp - Math.sin(vp) * 21 * dt - (.0011 - save.up[1] * .00022) * sp * sp * dt - .4 * dt; ns = Math.min(ns, maxV() + 12); if (ns < 17 && vp > -.25) vp = lerp(vp, -.4, damp(3, dt));
      v.set(Math.sin(vyaw) * Math.cos(vp), Math.sin(vp), Math.cos(vyaw) * Math.cos(vp)).multiplyScalar(ns);
      for (const c of thermals) { const dx = p.x - c.i * P, dz = p.z - c.j * P; if (dx * dx + dz * dz < 900 && p.y < 170) { p.y += 17 * dt; } }
      if (press.main) { if (!attach()) set('air'); } break;
    }
    case 'wall': {
      if (press.main) { v.addScaledVector(pl.n, 17); v.y = Math.max(v.y, 0) * .4 + 15; set('air'); pl.re = .25; whoosh(400, 1400, .25, .25); break; }
      const into = -w.dot(pl.n), tx = tmp.copy(w).addScaledVector(pl.n, into), dy = inp.dive ? -26 : into > .15 ? 21 : wl > .1 ? 3 : -5;
      const k = damp(2.4, dt); v.x += (tx.x * 24 - v.x) * k; v.z += (tx.z * 24 - v.z) * k; v.y += (dy - v.y) * damp(4, dt); v.addScaledVector(pl.n, -v.dot(pl.n)); pl.run += v.length() * dt;
      const b = pl.wb; if (p.y > b.y1 + .3) { v.y = 9; v.addScaledVector(pl.n, -9); set('air'); pl.re = .2; break; }
      if (Math.abs(p.x - b.x) > b.hx + EXT + .05 || Math.abs(p.z - b.z) > b.hz + EXT + .05) { v.y += 5; set('air'); break; }
      if (-w.dot(pl.n) < -.6 && pl.t > .25) { v.addScaledVector(pl.n, 7); set('air'); } break;
    }
    case 'zip': {
      if (press.main) pl.launch = true; const d = tmp.subVectors(pl.tgt, p), l = d.length(), s = 68; d.divideScalar(l || 1);
      if (l < s * dt * 1.5 || pl.t > 2.4) { cut(); p.copy(pl.tgt); const h = tmp2.set(d.x, 0, d.z).normalize(); if (h.lengthSq() < .1) h.copy(pl.face); if (pl.launch || inp.main) { v.copy(h).multiplyScalar(40); v.y = 17; set('air'); pl.re = .3; flow('Запуск с края', 50); whoosh(400, 2400, .4, .4); shake = .3; } else { v.set(0, 0, 0); pl.face.copy(h); set('ground'); pl.perch = true; pl.land = .4; } tut('point'); break; }
      v.copy(d).multiplyScalar(s); break;
    }
  }
  if (pl.st !== 'swing') p.addScaledVector(v, dt);
  if (pl.st !== 'zip') {
    const vy = v.y, [fl, wl2] = collide();
    if (fl && pl.st !== 'ground' && v.y <= .01) { const hard = vy < -30; if (pl.st === 'swing') cut(); if (pl.trick > .25) { combo.s = 0; combo.n = 0; toast('Трюк сорван'); } else bank(); set('ground'); v.y = 0; pl.land = hard ? .55 : .25; pl.trick = 0; pl.zips = 2 + save.up[2]; if (hard) { shake = .7; tone(90, 40, .3, .3); } whoosh(300, 120, .2, .3); if (inp.dive) pl.charge = .01; }
    else if (wl2 && pl.st !== 'ground') {
      const o = v.dot(pl.n); if (pl.st !== 'wall') { const sp = v.length(); if (o < -sp * .45 || pl.st === 'air') { if (pl.st === 'swing') cut(); v.addScaledVector(pl.n, -o); if (-o > 8) v.y = Math.max(v.y, Math.min(24, -o * .55)); pl.wb = wl2; pl.trick = 0; set('wall'); pl.zips = 2 + save.up[2]; whoosh(300, 200, .15, .2); } else if (o < 0) v.addScaledVector(pl.n, -o * 1.15); }
    } else if (wl2 && pl.st === 'ground' && v.dot(pl.n) < -5 && wl > .3) { pl.wb = wl2; v.y = 13; set('wall'); }
    if (pl.st === 'wall' && !wl2) { p.addScaledVector(pl.n, -.12); }
  }
  hs > 2 && pl.st !== 'wall' && pl.face.set(v.x, 0, v.z).normalize(); pl.land = Math.max(0, pl.land - dt);
  for (const k in press) press[k] = false;
}

// ---------- вид героя ----------
const qT = new T.Quaternion(), bx = V(), by = V(), bz = V(), upV = V(0, 1, 0);
function basis(f, u) { bz.copy(f).normalize(); bx.crossVectors(u, bz); if (bx.lengthSq() < .001) bx.set(1, 0, 0); bx.normalize(); by.crossVectors(bz, bx); return qT.setFromRotationMatrix(_m.makeBasis(bx, by, bz)); }
function animate(dt) {
  const { p, v } = pl, sp = v.length(); let ps = PS.idle, k = 12, flip = false; const f = V().copy(pl.face), u = V(0, 1, 0); let off = 0;
  const rn = pl.run * .62, S = Math.sin(rn), C = Math.cos(rn);
  const running = () => { const q = clamp(sp / 17, .3, 1.2), a = PS.idle.slice(); a[0] = .28 * q; a[2] = -.15; a[3] = S * .95 * q; a[6] = -S * .95 * q; a[5] = a[8] = -1.45; a[4] = a[7] = .16; a[9] = (-S * .95 - .22) * q; a[12] = (S * .95 - .22) * q; a[11] = (.35 + Math.max(0, C) * 1.5) * q; a[14] = (.35 + Math.max(0, -C) * 1.5) * q; k = 24; return a; };
  switch (pl.st) {
    case 'ground': if (pl.charge > 0 || pl.land > 0) { ps = PS.crouch; off = -.42; } else if (sp > 1.5) { ps = running(); off = Math.abs(C) * .07 - .06; } else if (pl.perch) { ps = PS.perch; off = -.5; } break;
    case 'air': if (pl.dash) { ps = PS.zip; f.copy(v); } else if (inp.dive && v.y < 0) { ps = PS.dive; k = 7; u.copy(pl.face); f.set(0, -1, 0); bz.copy(v).normalize(); u.copy(bz); f.copy(pl.face).multiplyScalar(-bz.y).add(tmp.set(0, Math.hypot(bz.x, bz.z), 0)).negate().normalize(); } else { ps = v.y > 2 ? PS.rise : PS.fall; k = 6; u.addScaledVector(pl.face, clamp(sp * .009, 0, .5)); } break;
    case 'swing': u.subVectors(pl.piv, p).normalize(); f.copy(v); const m = clamp(v.y / Math.max(10, sp) * .8 + .5, 0, 1); ps = PS.swingD.map((a, i) => lerp(a, PS.swingU[i], m)); k = 9; flip = pl.hand === 'L'; break;
    case 'glide': ps = PS.glide; u.copy(v).normalize(); { const h = tmp.set(-pl.face.z, 0, pl.face.x), b = clamp(wrapA(yaw - Math.atan2(v.x, v.z)) * -1.2 + inp.x * .6, -1, 1); f.set(0, -1, 0).addScaledVector(h, -b * .7); } break;
    case 'wall': ps = running(); if (sp < 6) ps = PS.crouch; u.copy(pl.n); f.copy(sp > 2 ? v : UP); off = -.25; break;
    case 'zip': ps = PS.zip; u.copy(v).normalize(); u.y += .25; f.copy(pl.face); f.y -= .9; break;
  }
  if (pl.trick > 0) ps = pl.kind < 2 ? PS.tuck : PS.star;
  if (mode === 'title') { ps = PS.perch.slice(); ps[2] += Math.sin(time * .8) * .06; ps[0] += Math.sin(time * 1.6) * .015; off = -.5; }
  hero.quaternion.slerp(basis(f, u), damp(pl.st === 'ground' ? 14 : 10, dt)); hero.position.copy(p); hips.position.y = lerp(hips.position.y, off, damp(14, dt)); applyPose(ps, damp(k, dt), flip);
  const tr = pl.trick > 0 ? 1 - pl.trick : 0, e = tr * tr * (3 - 2 * tr); spin.quaternion.setFromAxisAngle(pl.ax, e * Math.PI * 2 * pl.trickD * (pl.kind > 1 ? 2 : 1));
  for (const w of wings) { w.scale.x = lerp(w.scale.x, w.userData.s * (pl.wing ? 1 : .001), damp(12, dt)); w.visible = Math.abs(w.scale.x) > .02; w.rotation.y = Math.sin(time * 9) * .03; }
  // шарф
  hero.updateMatrixWorld(true); J.torso.localToWorld(sc[0].set(0, .5, -.1)); const wd = Math.min(dt, .033);
  for (let i = 1; i < SN; i++) { const a = sc[i], o = scO[i]; tmp.subVectors(a, o).multiplyScalar(.9); o.copy(a); a.add(tmp); a.y -= 7 * wd * wd * 6; const fl = .02 + sp * .0011; a.x += (Math.sin(time * 11 + i * .9) * fl + .012) * wd * 30; a.y += Math.cos(time * 9 + i * .8) * fl * wd * 22; tmp.subVectors(a, sc[i - 1]); const l = tmp.length(); if (l > .15) a.copy(sc[i - 1]).addScaledVector(tmp, .15 / l); if (l > 6) o.copy(a); }
  const A = scG.attributes.position; for (let i = 0; i < SN; i++) { const n = sc[Math.min(i + 1, SN - 1)], b = sc[Math.max(0, i - 1)]; tmp.subVectors(n, b).cross(tmp2.subVectors(cam.position, sc[i])).normalize().multiplyScalar(.05 + i * .006); A.setXYZ(i * 2, sc[i].x + tmp.x, sc[i].y + tmp.y, sc[i].z + tmp.z); A.setXYZ(i * 2 + 1, sc[i].x - tmp.x, sc[i].y - tmp.y, sc[i].z - tmp.z); } A.needsUpdate = true;
}

// ---------- камера ----------
const cp = V(), cf = V(), look3 = V(); let fov = 65, roll = 0, dist = 7, shake = 0; const cl = [];
function camera(dt) {
  if (mode === 'title') { const a = 2.62 + Math.sin(time * .12) * .22, d = innerWidth < innerHeight ? 5.6 : 4.4; cam.position.set(pl.p.x + Math.sin(a) * d, pl.p.y + .9, pl.p.z + Math.cos(a) * d); look3.copy(pl.p); look3.y -= innerWidth < innerHeight ? .9 : .5; if (innerWidth > innerHeight) { look3.x += Math.cos(a) * -1.7; look3.z += Math.sin(a) * 1.7; } cam.fov = 60; cam.updateProjectionMatrix(); cam.lookAt(look3); cp.copy(pl.p); return; }
  const v = pl.v, sp = v.length(), hs = Math.hypot(v.x, v.z); lookT += dt;
  if (lookT > .9 && hs > 9 && pl.st !== 'wall' && pl.st !== 'glide' && !pl.loop) { const d = wrapA(Math.atan2(v.x, v.z) - yaw); if (Math.abs(d) < 2.4) yaw += d * damp(1.5, dt); const tp = clamp(.1 - v.y / Math.max(30, sp) * .42, -.2, .62); pitch += (tp - pitch) * damp(1.2, dt); }
  if (lookT > .9 && pl.st === 'glide') pitch += (.12 - pitch) * damp(.8, dt);
  cp.x += (pl.p.x - cp.x) * damp(20, dt); cp.z += (pl.p.z - cp.z) * damp(20, dt); cp.y += (pl.p.y - cp.y) * damp(15, dt); const lag = cp.distanceTo(pl.p); if (lag > 3.2) cp.lerp(pl.p, 1 - 3.2 / lag);
  const cy = Math.cos(pitch); cf.set(Math.sin(yaw) * cy, -Math.sin(pitch), Math.cos(yaw) * cy);
  const want = 5.6 + clamp(sp / 60, 0, 1) * 2.6 + (pl.st === 'glide' ? 1.2 : 0); look3.copy(cp); look3.y += 1.15; tmp.copy(look3).addScaledVector(cf, -want); near(look3.x, look3.z, 14, cl); const t = ray(look3, tmp, cl, .45); const dd = Math.max(1.4, want * t); dist = dd < dist ? lerp(dist, dd, damp(25, dt)) : lerp(dist, dd, damp(4, dt));
  cam.position.copy(look3).addScaledVector(cf, -dist); cam.position.y = Math.max(cam.position.y, .6);
  shake = Math.max(0, shake - dt * 1.8); const sh = shake * shake * .5 + Math.max(0, sp - 48) * .0009; cam.position.x += Math.sin(time * 61) * sh; cam.position.y += Math.sin(time * 73) * sh;
  cam.lookAt(tmp.copy(cam.position).add(cf)); const side = v.x * Math.cos(yaw) - v.z * Math.sin(yaw); const tr = pl.st === 'swing' ? clamp(-inp.x * .1 + (pl.hand === 'R' ? .045 : -.045) - side * .003, -.2, .2) : pl.st === 'glide' ? -inp.x * .14 : 0; roll += (tr - roll) * damp(3.5, dt); cam.rotateZ(roll);
  const tf = 64 + clamp((sp - 12) / 60, 0, 1) * 32 + (innerWidth < innerHeight ? 10 : 0); fov += (tf - fov) * damp(3.2, dt); cam.fov = fov; cam.updateProjectionMatrix();
}
// штрихи скорости
const LN = 70, lnA = new Float32Array(LN * 6), lnP = Array.from({ length: LN }, () => V((Math.random() - .5) * 40, (Math.random() - .5) * 30, (Math.random() - .5) * 60)), lnG = new T.BufferGeometry(); lnG.setAttribute('position', new T.BufferAttribute(lnA, 3));
const lines = new T.LineSegments(lnG, new T.LineBasicMaterial({ color: 0xfff0dc, transparent: true, opacity: 0, fog: false, depthWrite: false })); lines.frustumCulled = false; scene.add(lines);
function streaks() { const sp = pl.v.length(), o = mode === 'play' ? clamp((sp - 30) / 45, 0, .5) : 0; lines.material.opacity = o; lines.visible = o > .01; if (!lines.visible) return; const m = (a, r) => ((a % r) + r * 1.5) % r - r / 2, c = cam.position; lnP.forEach((q, i) => { const x = m(q.x - c.x, 40), y = m(q.y - c.y, 30), z = m(q.z - c.z, 60), n = Math.hypot(x, y, z) < 5 ? 0 : .035; lnA.set([c.x + x, c.y + y, c.z + z, c.x + x + pl.v.x * n, c.y + y + pl.v.y * n, c.z + z + pl.v.z * n], i * 6); }); lnG.attributes.position.needsUpdate = true; }

// ---------- доставка, искры, трюки ----------
const beam = new T.Mesh(new T.CylinderGeometry(3.2, 3.2, 260, 20, 1, true).translate(0, 130, 0), new T.MeshBasicMaterial({ color: 0xff7a55, transparent: true, opacity: .28, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
const ring = new T.Mesh(new T.TorusGeometry(5, .22, 8, 48).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffe0c8 })); scene.add(beam, ring);
// восходящие потоки над парками
const dot = document.createElement('canvas'); dot.width = dot.height = 32; { const x = dot.getContext('2d'), g = x.createRadialGradient(16, 16, 2, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(1, '#fff0'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); }
const thM = new T.PointsMaterial({ map: new T.CanvasTexture(dot), color: 0xfff0d0, size: .9, transparent: true, opacity: .55, depthWrite: false }), thG = new T.BufferGeometry(); thG.setAttribute('position', new T.BufferAttribute(new Float32Array(1200), 3)); const thPts = new T.Points(thG, thM); thPts.frustumCulled = false; scene.add(thPts);
function thermalFx() { const A = thG.attributes.position; let n = 0; const c = thermals.slice().sort((a, b) => Math.hypot(a.i * P - pl.p.x, a.j * P - pl.p.z) - Math.hypot(b.i * P - pl.p.x, b.j * P - pl.p.z)).slice(0, 5); for (const q of c) for (let i = 0; i < 80; i++) { const y = (i * 2.13 + time * 17) % 170, a = i * 2.4 + time * .9, r = 8 + (i % 7) * 3; A.setXYZ(n++, q.i * P + Math.cos(a) * r, y, q.j * P + Math.sin(a) * r); } thG.setDrawRange(0, n); A.needsUpdate = true; }
const job = { p: V(), t: 0, par: 30, wait: 0, name: '' }, WHAT = ['Горячие булочки', 'Старые пластинки', 'Чертежи обсерватории', 'Письмо без адреса', 'Рассада для крыши', 'Запчасти для радио', 'Билеты на вечер', 'Лекарство для кота'];
function newJob() {
  const i0 = Math.round(pl.p.x / P), j0 = Math.round(pl.p.z / P); let c, tries = 0; do { const a = Math.random() * 6.283, d = 4 + Math.random() * 3; c = cell(i0 + Math.round(Math.cos(a) * d), j0 + Math.round(Math.sin(a) * d)); } while ((c.park || !c.b.length || Math.max(...c.b.map(b => b.y1)) > 170) && ++tries < 60);
  const b = c.b.reduce((a, b) => b.y1 > a.y1 ? b : a, { y1: 0, x: c.i * P, z: c.j * P }); job.p.set(b.x, b.y1, b.z); job.t = 0; job.wait = 0; job.par = Math.round(job.p.distanceTo(pl.p) / 24 + 9); job.name = WHAT[save.done % WHAT.length]; beam.position.copy(job.p); ring.position.copy(job.p);
}
function jobs(dt) {
  if (job.wait > 0) { job.wait -= dt; beam.visible = ring.visible = false; if (job.wait <= 0) newJob(); return; } beam.visible = ring.visible = true; job.t += dt; ring.position.y = job.p.y + 1.4 + Math.sin(time * 2) * .6;
  const dx = pl.p.x - job.p.x, dz = pl.p.z - job.p.z, dy = pl.p.y - job.p.y; if (dx * dx + dz * dz < 64 && dy > -2 && dy < 12) { const fast = job.t < job.par, g = fast ? 40 : 20; save.done++; save.sparks += g; store(); toast(`Доставлено${fast ? ' вовремя' : ''}! +${g} искр`); [523, 659, 784, 1046].forEach((f, i) => tone(f, f, .35, .08, 'triangle', i * .09)); job.wait = 2.5; }
}
function sparksTick() { for (let i = live.length - 1; i >= 0; i--) { const s = live[i], dx = s[0] - pl.p.x, dy = s[1] - pl.p.y, dz = s[2] - pl.p.z; if (dx * dx + dy * dy + dz * dz < 30) { taken.add(s[3]); live.splice(i, 1); save.sparks++; spDirty = true; combo.sp = ((combo.sp || 0) + 1) % 9; const f = 700 * 2 ** (combo.sp / 12); tone(f, f * 1.5, .16, .06); } } if (spDirty) { spDirty = false; pools.sp.begin(); for (const s of live) pools.sp.add(s[0], s[1], s[2], 1, 1.4, 1); pools.sp.end(); store(); } }
const combo = { s: 0, n: 0, t: 0, last: '' };
function flow(name, pts) { combo.n++; combo.s += pts; combo.t = 5; combo.last = name; }
function bank() { if (!combo.n) return; const g = Math.floor(combo.s * combo.n / 100); if (g > 0) { save.sparks += g; store(); toast(`Серия ×${combo.n}: +${g} искр`); tone(660, 990, .25, .07); } combo.s = combo.n = 0; }

function findPoint() {
  zipT = null; if (pl.st === 'zip') return; let bs = .26; near(pl.p.x, pl.p.z, 115, list); const o = cam.position, L2 = list.slice();
  for (const b of L2) { if (b.y1 > pl.p.y + 70) continue; const d0 = Math.hypot(b.x - o.x, b.z - o.z); for (const k of [d0 - Math.min(b.hx, b.hz), d0]) { tmp.copy(o).addScaledVector(cf, k); const x = clamp(tmp.x, b.x - b.hx + .4, b.x + b.hx - .4), z = clamp(tmp.z, b.z - b.hz + .4, b.z + b.hz - .4); const ex = b.hx - Math.abs(x - b.x), ez = b.hz - Math.abs(z - b.z); // к ближайшему краю
      tmp2.set(ex < ez ? b.x + Math.sign(x - b.x || 1) * (b.hx - .4) : x, b.y1 + FT, ex < ez ? z : b.z + Math.sign(z - b.z || 1) * (b.hz - .4)); const d = tmp2.distanceTo(pl.p); if (d < 12 || d > 105) continue; const an = _a.subVectors(tmp2, o).normalize().angleTo(cf); if (an < bs && ray(look3, _b.copy(tmp2).setY(tmp2.y + .3), L2) > .985) { bs = an; zipT = tmp2.clone(); } } }
}

// ---------- интерфейс ----------
const KN = () => isTouch ? { main: 'кнопку «Трос»', dive: '«Нырок»', wing: '«Крылья»', trick: '«Трюк»', point: '«К точке»' } : usePad ? { main: 'R2', dive: 'L2', wing: '△', trick: '□', point: 'R1' } : { main: 'ПРОБЕЛ или левую кнопку мыши', dive: 'SHIFT', wing: 'F', trick: 'R', point: 'E' };
const TUT = [['swing', k => `Нажми ${k.main}, чтобы спрыгнуть. Ниже крыш нажми и держи: зацепишься тросом`], ['perfect', k => `Отпусти трос на взлёте, на середине подъёма: будет ускорение`], ['dive', k => `В воздухе держи ${k.dive}: пике разгоняет следующий мах`], ['trick', k => `В полёте нажми ${k.trick} вместе с направлением: трюк`], ['wing', k => `Нажми ${k.wing}: раскроются крылья. Над парками есть восходящий поток`], ['point', k => `Наведись на край крыши и нажми ${k.point}. Держи ${k.main} по прилёте: запуск с края`], ['loop', k => `На быстром махе держи ${k.dive} на подъёме: мёртвая петля`]];
let tutI = save.learned ? TUT.length : 0; function tut(id) { if (TUT[tutI]?.[0] === id) { tutI++; if (tutI === TUT.length) { save.learned = true; store(); toast('Город твой'); } } }
let toastT = 0; function toast(s) { $('toast').textContent = s; $('toast').style.opacity = 1; toastT = 2; }
const pr3 = V(), txt = {}; const put = (id, s) => { if (txt[id] !== s) $(id).textContent = txt[id] = s; };
function hud(dt) {
  put('sv', String(Math.round(pl.v.length() * 3.6))); put('sp', String(save.sparks)); toastT -= dt; if (toastT < 0) $('toast').style.opacity = 0;
  if (combo.n) { combo.t -= dt; put('cv', `${combo.s} ×${combo.n}`); put('cn', combo.last); if (combo.t < 0) bank(); } $('combo').style.opacity = combo.n ? 1 : 0;
  put('hint', TUT[tutI] ? TUT[tutI][1](KN()) : ''); $('hint').hidden = !TUT[tutI];
  const left = Math.ceil(job.par - job.t); put('job', job.wait > 0 ? 'Следующий заказ уже летит' : `${job.name}: ${left > 0 ? `успей за ${left} с, будет премия` : 'премия сгорела, но заказ ждут'}`);
  const W = innerWidth, H = innerHeight; $('way').hidden = job.wait > 0; pr3.copy(job.p); pr3.y += 6; const d = pr3.distanceTo(pl.p); pr3.applyMatrix4(cam.matrixWorldInverse); const back = pr3.z > 0; pr3.applyMatrix4(cam.projectionMatrix); let x = pr3.x, y = pr3.y; if (back) { x = -x; y = -.8; const m = Math.max(Math.abs(x), .01); x = x / m; } x = clamp(x, -.84, .84); y = clamp(y, isTouch ? .05 : -.5, .56);
  $('way').style.transform = `translate(${(x * .5 + .5) * W}px,${(-y * .5 + .5) * H}px) translate(-50%,-50%)`; put('wd', Math.round(d) + ' м');
  $('mark').hidden = !zipT; if (zipT) { pr3.copy(zipT); pr3.y -= FT; pr3.project(cam); $('mark').style.transform = `translate(${(pr3.x * .5 + .5) * W}px,${(-pr3.y * .5 + .5) * H}px)`; }
}
const UPS = [['Лёгкие подошвы', 'Выше предельная скорость на махе'], ['Крылья', 'Дольше держат скорость в планировании'], ['Катушка', 'Ещё один рывок до следующего маха'], ['Пружина', 'Выше прыжок с зарядом']], cost = l => [60, 160, 320][l];
function shop() { $('ups').innerHTML = UPS.map(([n, d], i) => { const l = save.up[i]; return `<div class="up"><b>${n}, уровень ${l} из 3</b><span>${d}</span><button data-u="${i}" ${l > 2 || save.sparks < cost(l) ? 'disabled' : ''}>${l > 2 ? 'Максимум' : cost(l) + ' искр'}</button></div>`; }).join(''); $('snd').textContent = 'Звук: ' + (save.snd ? 'включён' : 'выключен'); $('sens').value = save.sens; }
$('ups').addEventListener('click', e => { const u = e.target.dataset.u; if (u === undefined) return; const l = save.up[u]; if (l > 2 || save.sparks < cost(l)) return; save.sparks -= cost(l); save.up[u]++; store(); shop(); tone(520, 1040, .3, .08); });
$('snd').onclick = () => { save.snd = !save.snd; if (master) master.gain.value = save.snd ? .8 : 0; store(); shop(); }; $('sens').oninput = e => { save.sens = +e.target.value; store(); };
function home() { cut(); pl.p.set(0, 119, 23.2); pl.v.set(0, 0, 0); pl.face.set(0, 0, 1); set('ground'); pl.perch = true; yaw = 0; pitch = .12; cp.copy(pl.p); rebuild(0, 0); newJob(); }
$('home').onclick = () => { home(); resume(); };
function pause() { mode = 'pause'; release(); if (locked) document.exitPointerLock(); shop(); $('pause').hidden = false; $('touch').hidden = true; $('pauseB').hidden = true; if (wind) wind.gain.value = 0; }
function play() { mode = 'play'; for (const k in press) press[k] = false; $('hud').hidden = false; $('touch').hidden = !isTouch; $('pauseB').hidden = false; audio(); lock(); document.activeElement?.blur(); }
function resume() { $('pause').hidden = true; play(); }
function begin() { if ($('start').disabled) return; $('title').hidden = true; yaw = 0; pitch = .12; cp.copy(pl.p); play(); newJob(); }
$('start').onclick = begin; $('resume').onclick = resume; $('pauseB').onclick = pause; document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(); });
document.body.classList.toggle('touch', isTouch);
const keyHtml = (isTouch ? [['Левый палец', 'движение'], ['Правый палец', 'камера'], ['Трос', 'прыжок, держать: мах'], ['Нырок', 'пике, на земле заряд прыжка']] : [['WASD', 'движение'], ['Мышь', 'камера'], ['Пробел / ЛКМ', 'прыжок, держать: мах'], ['Shift', 'пике, на земле заряд прыжка'], ['Q', 'рывок'], ['E', 'к точке'], ['F', 'крылья'], ['R', 'трюк'], ['Esc', 'пауза'], ['Геймпад', 'R2 трос, L2 пике, L1 рывок, R1 к точке, △ крылья, □ трюк']]).map(([a, b]) => `<span><b>${a}</b> ${b}</span>`).join(''); $('keys').innerHTML = $('keys2').innerHTML = keyHtml;

// ---------- цикл ----------
let time = 0, last = 0, acc = 0, fr = 0, slow = 0; const H = 1 / 120;
function sim(dt) { acc = Math.min(acc + dt, .12); while (acc >= H) { step(H); acc -= H; } }
function render(dt) {
  if (mode === 'play') { rebuild(pl.p.x, pl.p.z); jobs(dt); sparksTick(); }
  animate(dt); camera(dt); drawRopes(dt); traffic(time, pl.p.x, pl.p.z); thermalFx(); streaks(); if (fr++ % 5 === 0 && mode === 'play') { cam.updateMatrixWorld(); findPoint(); } if (mode === 'play') { cam.updateMatrixWorld(); hud(dt); }
  sky.position.copy(cam.position); sky.material.uniforms.t.value = time; ground.position.set(Math.round(cam.position.x / P) * P, 0, Math.round(cam.position.z / P) * P);
  const sx = Math.round(pl.p.x / 4) * 4, sy = Math.round(pl.p.y / 4) * 4, sz = Math.round(pl.p.z / 4) * 4; sun.target.position.set(sx, sy, sz); sun.position.set(sx, sy, sz).addScaledVector(SUN, 350);
  if (wind) { const s = pl.v.length(); wind.gain.setTargetAtTime(mode === 'play' ? clamp((s - 6) / 70, 0, 1) ** 1.4 * .42 : 0, AC.currentTime, .12); windF.frequency.setTargetAtTime(260 + s * 14, AC.currentTime, .12); }
  if (!dbg.nodraw) renderer.render(scene, cam);
}
function loop(ms) {
  requestAnimationFrame(loop); const raw = (ms - last) / 1000; last = ms; const dt = clamp(raw, .001, .05); if (dbg.stop) return; readInput(dt); if (mode === 'pause') return; time += dt; if (mode === 'play') sim(dt); render(dt);
  // Слабое устройство: сначала снижаем разрешение, потом отключаем тени.
  slow = lerp(slow, raw > .024 ? 1 : 0, .02); if (slow > .7 && mode === 'play') { slow = 0; if (pr > .85) { pr *= .8; renderer.setPixelRatio(pr); resize(); } else if (sun.castShadow) sun.castShadow = false; }
}
const dbg = { stop: false }; window.strizh = { dbg, pl, inp, press, sim, render, save, job, setYaw: (a, b) => { yaw = a; pitch = b ?? pitch; lookT = 9; }, adv: d => time += d, get zipT() { return zipT; }, src, get yaw() { return yaw; }, get tut() { return tutI; } };
rebuild(0, 0); for (const q of [...sc, ...scO]) q.copy(pl.p); $('start').disabled = false; $('start').textContent = 'Взлететь'; requestAnimationFrame(loop);
