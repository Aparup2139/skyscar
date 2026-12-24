'use strict';
/* SKYSCAR graphics: everything on screen is generated here, no image or model files. */
const lin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const gl3 = h => 'vec3(' + lin(h).map(v => v.toFixed(5)).join(',') + ')';
const ECOL = ELEMENTS.map(e => new THREE.Vector3(...lin(e.col)));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

const SAFE = `
float ss(float a,float b,float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }
vec3 ss(float a,float b,vec3 x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }
float pw(float a,float b){ return a<=0.?0.:pow(a,b); }
`;
const COMMON = `
precision highp int;
uniform vec3 uP; uniform float uR; uniform float uTime; uniform vec3 uSun; uniform float uSpace,uDusk; uniform vec3 uTint; uniform vec3 uEC[6];
uniform highp sampler2D uHT;
float sq(float x){ return x*x; }
vec3 bend(vec3 w){ vec2 d=w.xz-uP.xz; w.y-=dot(d,d)/(2.*uR); return w; }
float hTex(ivec2 i){ return texelFetch(uHT,i&1023,0).r; }
float hAt(vec2 p){ p/=8.; vec2 f=floor(p),r=p-f; ivec2 i=ivec2(f);
  float a=hTex(i),b=hTex(i+ivec2(1,0)),c=hTex(i+ivec2(0,1)),d=hTex(i+ivec2(1,1));
  return mix(mix(a,b,r.x),mix(c,d,r.x),r.y); }
vec3 skyCol(vec3 d){
  float s=max(dot(d,uSun),0.), az=dot(normalize(d.xz+1e-4),normalize(uSun.xz))*.5+.5, h=max(d.y,0.);
  vec3 hor=mix(${gl3('#3f8ea8')},${gl3('#ffae66')},pow(az,2.4));
  hor=mix(hor,uTint,.34);
  vec3 z=mix(${gl3('#0f4468')},${gl3('#020813')},uSpace);
  vec3 c=mix(hor,z,1.-exp(-h*mix(3.3,16.,uSpace)));
  c+=${gl3('#ffb070')}*(pow(s,7.)*.22+pow(s,60.)*.55);
  return mix(c,c*vec3(.10,.17,.30),uDusk); }
vec3 fog(vec3 c,vec3 w){
  vec3 v=w-cameraPosition; float L=length(v); vec3 d=v/L;
  float k=1./340., a=max(cameraPosition.y+40.,0.)*k, b=max(w.y+40.,-60.)*k, dy=b-a;
  float dens=abs(dy)<.01?exp(-a):(exp(-a)-exp(-b))/dy;
  float f=1.-exp(-pow(L*dens/mix(1250.,1750.,uSpace),1.4));
  vec3 fc=skyCol(normalize(vec3(d.x,max(d.y,.015),d.z)));
  fc=mix(fc,${gl3('#5fb0cf')},uSpace*.7); f*=1.-.35*uDusk;
  return mix(c,fc,clamp(f,0.,1.)); }
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
`;
const SUNL = gl3('#ffd0a0');

class Gfx {
  constructor(canvas, low) {
    this.low = low;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    if (!r.capabilities.isWebGL2) throw new Error('webgl2');
    r.autoClear = false; r.setClearColor(0, 1); r.setPixelRatio(1);
    this.hf = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    this.ladder = [[1.6, 4], [1.25, 4], [1.25, 2], [1, 2], [.85, 2], [.8, 0], [.65, 0], [.5, 0]]; this.q = low ? 2 : 0;
    this.scene = new THREE.Scene(); this.gscene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = true;
    this.cam = new THREE.PerspectiveCamera(70, 1, 1, 12000); this.gcam = new THREE.PerspectiveCamera(38, 1, .1, 400);
    this.U = {
      uP: { value: V3(0, 0, 0) }, uR: { value: 20000 }, uTime: { value: 0 }, uSun: { value: V3(0, 1, 0) }, uSpace: { value: 0 }, uDusk: { value: 0 }, uTint: { value: V3(1, .6, .4) }, uEC: { value: ECOL },
      uHT: { value: null }, uNT: { value: null }, uST: { value: null }, uWA: { value: null }, uWB: { value: null }, uNZ: { value: this.noiseTex() },
      uHot: { value: 1 }, uRing: { value: new THREE.Vector4(0, 0, 0, 0) }, uFront: { value: new THREE.Vector4(0, 0, 0, 0) }
    };
    this.shake = 0; this.flash = 0; this.fov = 70; this.camP = V3(0, 0, 0); this.camL = V3(0, 0, 0); this.camYaw = 0; this.roll = 0;
    this.motion = 1; this.spray = 0; this.tint = V3(1, .6, .4);
    this.initPost();
  }
  mat(o) {
    const u = Object.assign({}, this.U, o.u || {});
    /* pow() of a negative and smoothstep() with falling edges are undefined on some GPUs: route both through safe versions */
    const fix = q => q.replace(/\bsmoothstep\(/g, 'ss(').replace(/\bpow\(/g, 'pw(');
    return new THREE.ShaderMaterial(Object.assign({ uniforms: u, vertexShader: SAFE + fix(COMMON + o.v), fragmentShader: SAFE + fix(COMMON + o.f) }, o.p || {}));
  }

  /* Tiling noise: r soft fbm, g cell edges (cracks), b fine grain, a ridged */
  noiseTex() {
    const S = 256, pn = makeNoise(777), r = rng(5), d = new Uint8Array(S * S * 4), C = 14, px = [], py = [];
    for (let i = 0; i < C * C; i++) { px.push(r()); py.push(r()); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S; let f = 0, a = .5, rd = 0;
      for (let o = 0, p = 4; o < 5; o++, p *= 2, a *= .5) { const n = pn(u * p, v * p, p, o * 13); f += n * a * 1.5; rd += (1 - Math.abs(n) * 2.6) * a; }
      const cx = u * C, cy = v * C, ci = Math.floor(cx), cj = Math.floor(cy); let d1 = 9, d2 = 9;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = ((cj + j + C) % C) * C + (ci + i + C) % C, dx = ci + i + px[k] - cx, dy = cj + j + py[k] - cy, q = Math.sqrt(dx * dx + dy * dy); if (q < d1) { d2 = d1; d1 = q; } else if (q < d2) d2 = q; }
      const k = (y * S + x) * 4;
      d[k] = clamp(f * .5 + .5, 0, 1) * 255; d[k + 1] = clamp((d2 - d1) * 1.7, 0, 1) * 255; d[k + 2] = r() * 255; d[k + 3] = clamp(rd * .9, 0, 1) * 255;
    }
    const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }

  setWorld(w) {
    this.w = w; const U = this.U, T = THREE;
    const tex = (data, s, fmt, type, linear, mip) => {
      const t = new T.DataTexture(data, s, s, fmt, type); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = linear ? T.LinearFilter : T.NearestFilter;
      t.minFilter = mip ? T.LinearMipmapLinearFilter : t.magFilter; t.generateMipmaps = !!mip; t.needsUpdate = true; return t;
    };
    U.uHT.value = tex(w.H, N, T.RedFormat, T.FloatType, false); U.uNT.value = tex(w.nrm, N, T.RGBAFormat, T.UnsignedByteType, true);
    U.uST.value = tex(w.sc, N, T.RGBAFormat, T.UnsignedByteType, true);
    U.uWA.value = tex(w.wA, w.M, T.RGBAFormat, T.UnsignedByteType, true, true); U.uWB.value = tex(w.wB, w.M, T.RGBAFormat, T.UnsignedByteType, true, true);
    U.uSun.value.set(...w.sun);
    this.initTerrain(); this.initSky(); this.initObjects(); this.initWave(); this.initRider(); this.initFx(); this.initFall(); this.initGlobe();
  }
  /* Upload only the patches of ground that changed */
  flush() {
    const w = this.w, U = this.U;
    if (w.full) { w.full = false; w.dirty.length = 0; for (const t of ['uHT', 'uNT', 'uST']) U[t].value.needsUpdate = true; return; }
    if (!w.dirty.length) return;
    const pos = new THREE.Vector2();
    for (const [i0, j0, W, H] of w.dirty) {
      for (let a = 0; a < W;) {
        const x = (i0 + a) & MASK, cw = Math.min(W - a, N - x);
        for (let b = 0; b < H;) {
          const y = (j0 + b) & MASK, ch = Math.min(H - b, N - y), h = new Float32Array(cw * ch), n = new Uint8Array(cw * ch * 4), s = new Uint8Array(cw * ch * 4);
          for (let j = 0; j < ch; j++) { const k = (y + j) * N + x; h.set(w.H.subarray(k, k + cw), j * cw); n.set(w.nrm.subarray(k * 4, (k + cw) * 4), j * cw * 4); s.set(w.sc.subarray(k * 4, (k + cw) * 4), j * cw * 4); }
          pos.set(x, y);
          for (const [t, d] of [['uHT', h], ['uNT', n], ['uST', s]]) this.r.copyTextureToTexture(pos, { isDataTexture: true, image: { width: cw, height: ch, data: d } }, U[t].value);
          b += ch;
        }
        a += cw;
      }
    }
    w.dirty.length = 0;
  }

  /* ---------- ground ---------- */
  initTerrain() {
    const n = this.gn = this.low ? 96 : 128, pos = [], idx = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i - n / 2, 0, j - n / 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const v = `
uniform vec2 uCen; uniform float uCell,uGn; uniform vec4 uRing; varying vec3 vW; varying vec3 vB; varying float vRg;
void main(){
  vec2 g=position.xz, w=uCen+g*uCell; float e=max(abs(g.x),abs(g.y))/uGn, m=smoothstep(.7,.92,e);
  w-=fract(g*.5)*2.*uCell*m;
  float h=hAt(w); vRg=0.;
  if(uRing.w>0.){ float q=(length(w-uRing.xy)-uRing.z)/(16.+uRing.z*.1); vRg=exp(-q*q)*uRing.w; h+=vRg*38.; }
  vW=vec3(w.x,h,w.y); vB=bend(vW); gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.);
}`;
    const f = `
uniform vec3 uIn; uniform sampler2D uNT,uST,uWA,uWB,uNZ; uniform float uHot; uniform vec4 uFront; varying vec3 vW; varying vec3 vB; varying float vRg;
void main(){
  vec2 w=vW.xz;
  if(uIn.z>0.){ vec2 q=abs(w-uIn.xy); if(max(q.x,q.y)<uIn.z-.2) discard; }
  vec4 A=texture2D(uWA,(w+8.)/8192.), B=texture2D(uWB,(w+8.)/8192.), n4=texture2D(uNT,(w+4.)/8192.); vec2 hs=texture2D(uST,(w+4.)/8192.).xy;
  vec3 n; n.xz=(n4.xy*2.-1.)*1.25; n.y=sqrt(max(.06,1.-dot(n.xz,n.xz))); n=normalize(n);
  vec3 V=normalize(cameraPosition-vB); float dist=length(cameraPosition-vB), nr=exp(-dist/420.), md=exp(-dist/1500.);
  vec4 t0=texture2D(uNZ,w/760.), t1=texture2D(uNZ,w/128.), t2=texture2D(uNZ,w/31.+.37);
  float sh=n4.z; vec3 col=vec3(0.), em=vec3(0.); float gloss=0., sp=0.;
  float T=uTime;
  /* break up the borders between lands */
  A=max(A+(t1.r-.5)*.5*step(.02,A)*(1.-A),0.); B=max(B+(t1.a-.5)*.5*step(.02,B)*(1.-B),0.); float sum=dot(A,vec4(1.))+B.x+B.y; A/=sum; B/=sum;
  if(A.x>.004){
    vec3 c=mix(${gl3('#0b3a35')},${gl3('#2c8a4c')},smoothstep(.3,.75,t0.r+.25*(t1.r-.5))); c=mix(c,${gl3('#8fbf4a')},smoothstep(.55,.8,t1.r)*.55); c*=.6+.8*t2.r;
    float sp1=smoothstep(.93,1.,t2.b*.6+t1.r*.62)*nr;
    col+=A.x*c; em+=A.x*(${gl3('#5dffb0')}*sp1*1.6+${gl3('#19c39a')}*smoothstep(.62,.9,t1.a)*.10*(.6+.4*sin(T*1.4+w.x*.02)));
  }
  if(A.y>.004){
    vec4 a=texture2D(uNZ,w/150.+vec2(T*.021,T*.013)), b=texture2D(uNZ,w/67.-vec2(T*.03,-T*.019));
    vec3 wn=normalize(n+vec3(a.r-.5+(b.a-.5)*.6,0.,b.r-.5+(a.a-.5)*.6)*.55*(.25+md)); float fr=pow(1.-max(dot(wn,V),0.),4.);
    vec3 c=mix(${gl3('#02384f')},${gl3('#0fa3a6')},smoothstep(-20.,34.,vW.y)*.8+.2*a.r);
    float foam=smoothstep(.70,.86,a.a*.62+b.r*.45)*(.35+.65*nr);
    c=mix(c,skyCol(reflect(-V,wn)),.12+.6*fr); c=mix(c,vec3(.86,.96,.95),foam*.75);
    col+=A.y*c*1.05; sp+=A.y*pow(max(dot(reflect(-uSun,wn),V),0.),90.)*6.*sh; em+=A.y*${gl3('#14c8c0')}*.05;
  }
  if(A.z>.004){
    float rip=sin(dot(w,vec2(.21,.13))+t1.r*9.)*.5+.5; vec3 c=mix(${gl3('#a14e63')},${gl3('#f0a488')},smoothstep(.25,.8,t0.r+.3*t1.r-.1)); c*=.72+.32*rip*nr+.25*t2.r;
    float g=smoothstep(.985,1.,t2.b)*nr; col+=A.z*c; em+=A.z*mix(${gl3('#ff5fd2')},${gl3('#6ff0ff')},step(.5,t1.b))*g*2.4;
    em+=A.z*${gl3('#ff57c8')}*smoothstep(.10,.0,t1.g)*.16*smoothstep(.45,.7,t0.a);
  }
  if(A.w>.004){
    vec4 c1=texture2D(uNZ,w/210.+t1.r*.03); float ck=smoothstep(.13,.0,c1.g), ck2=smoothstep(.10,.0,t1.g)*.6, pu=.65+.35*sin(T*1.3+t0.r*22.);
    vec3 c=mix(${gl3('#120d10')},${gl3('#4a3436')},t1.r*t2.r*1.6); col+=A.w*c;
    float zone=smoothstep(.38,.62,t0.a); em+=A.w*mix(${gl3('#ff3b08')},${gl3('#ffc23a')},ck*ck)*(ck*2.6+ck2*.7)*zone*pu;
    em+=A.w*${gl3('#ff4a10')}*smoothstep(.75,.5,c1.g)*.05*zone;
  }
  if(B.x>.004){
    vec2 c=fract(w/32.)*32., q=min(c,32.-c), fw=fwidth(w)+.001; float lx=smoothstep(1.5+fw.x,.5,q.x), lz=smoothstep(1.5+fw.y,.5,q.y);
    vec2 id=floor(w/32.+.5); float hx=h11(id.x), hz=h11(id.y+31.);
    vec3 nx=mix(${gl3('#ff2f92')},${gl3('#27e7ff')},step(.5,hx)), nz=mix(${gl3('#7d6bff')},${gl3('#27e7ff')},step(.4,hz));
    float far=smoothstep(300.,1100.,dist);
    vec3 g=mix(${gl3('#0b1420')},${gl3('#22364d')},t1.r*.7+.3*t2.r); col+=B.x*g; gloss+=B.x*.5;
    float carx=smoothstep(.90,1.,fract(w.y/88.-T*(.6+hx)+hx*7.))*smoothstep(4.5,2.5,q.x), carz=smoothstep(.90,1.,fract(w.x/88.+T*(.6+hz)+hz*7.))*smoothstep(4.5,2.5,q.y);
    em+=B.x*mix((nx*lx+nz*lz)*1.3+(carx*nx+carz*nz)*2.6,(nx+nz)*.10,far);
  }
  if(B.y>.004){
    vec3 c=mix(${gl3('#6fb4d6')},${gl3('#d3e6ee')},smoothstep(.3,.7,t0.r+.35*(t1.r-.5))); float cr=smoothstep(.09,.0,t1.g)*smoothstep(.4,.7,t0.a);
    c=mix(c,${gl3('#0f78ad')},cr*.8); c*=.70+.28*t2.r; col+=B.y*c; gloss+=B.y*.35; em+=B.y*(${gl3('#2fc3ff')}*cr*.14+vec3(1.)*smoothstep(.988,1.,t2.b)*nr*1.5);
  }
  /* glass canyons */
  float D=n4.w; vec3 hue=uEC[int(clamp(hs.y*6.,0.,5.))]; float heat=hs.x*uHot;
  float gls=smoothstep(.10,.45,D);
  if(D>.02){
    vec3 gn=normalize(n+vec3(t1.r-.5,0.,t1.a-.5)*.35); float fr=pow(1.-max(dot(gn,V),0.),3.);
    vec3 gc=mix(hue*.07+.012,skyCol(reflect(-V,gn)),.18+.6*fr); col=mix(col,gc,gls*.94); em*=1.-gls; gloss=mix(gloss,1.,gls);
    float edge=smoothstep(.05,.2,D)*smoothstep(.62,.3,D); em+=hue*edge*(.85+.35*sin(T*2.+w.x*.03+w.y*.02))*(1.-heat)*1.25;
    em+=hue*smoothstep(.12,.0,t1.g)*gls*.35*(1.-heat);
  }
  if(heat>.01){ float k=heat*(.75+.5*t1.r); vec3 mol=mix(${gl3('#ff1e00')},${gl3('#ffa62b')},smoothstep(.45,1.15,k+.35*smoothstep(.22,.0,t1.g))); col*=1.-.8*smoothstep(0.,.5,heat); em+=mix(mol,hue,.16)*k*(1.5+2.4*smoothstep(.2,.0,t1.g)*k); }
  float ndl=max(dot(n,uSun),0.); vec3 amb=mix(${gl3('#2b4a5a')},${gl3('#8fc4dc')},n.y*.5+.5)*.52+uTint*.05;
  vec3 c=col*(${SUNL}*ndl*sh*2.5+amb)*mix(vec3(1.),vec3(.12,.17,.28),uDusk); c+=${SUNL}*sp; c+=${SUNL}*gloss*pow(max(dot(reflect(-uSun,n),V),0.),40.)*1.6*sh;
  /* the wave lights up the ground in front of it */
  vec2 wd=w-uFront.xy; c+=col*uEC[int(uFront.z)]*uFront.w*exp(-dot(wd,wd)/5200.)*1.3;
  if(vRg>.01) em+=mix(${gl3('#ff5a1a')},${gl3('#fff0c0')},vRg)*vRg*(1.+t1.a*2.)*1.2;
  gl_FragColor=vec4(fog(c+em,vB),1.);
}`;
    this.levels = [];
    for (let l = 0; l < 5; l++) {
      const m = new THREE.Mesh(g, this.mat({ v, f, u: { uCen: { value: new THREE.Vector2() }, uCell: { value: CELL << l }, uGn: { value: n / 2 }, uIn: { value: V3(0, 0, 0) } } }));
      m.frustumCulled = false; this.scene.add(m); this.levels.push(m);
    }
  }
  placeTerrain(x, z, fx, fz) {
    let pc = null;
    this.levels.forEach((m, l) => {
      const c = CELL << l, h = this.gn / 2 * c, s = c * 2, u = m.material.uniforms, cx = Math.round((x + fx * h * .3) / s) * s, cz = Math.round((z + fz * h * .3) / s) * s;
      u.uCen.value.set(cx, cz); if (pc) u.uIn.value.set(pc[0], pc[1], this.gn / 4 * c); pc = [cx, cz];
    });
  }

  /* ---------- sky ---------- */
  initSky() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const m = this.sky = new THREE.Mesh(g, this.mat({
      u: { uInv: { value: new THREE.Matrix4() } }, p: { depthWrite: false, depthFunc: THREE.LessEqualDepth },
      v: `uniform mat4 uInv; varying vec3 vD; void main(){ vec4 a=uInv*vec4(position.xy,1.,1.); vD=a.xyz/a.w; gl_Position=vec4(position.xy,1.,1.); }`,
      f: `uniform sampler2D uNZ; varying vec3 vD;
float moonHit(vec3 d,vec3 c,float r,out vec3 n){ float b=dot(d,c), q=b*b-1.+r*r; n=vec3(0.); if(q<0.||b<0.) return 0.; n=normalize(d*(b-sqrt(q))-c); return smoothstep(0.,.0006,q); }
void main(){
  vec3 d=normalize(vD), c=skyCol(d); float up=smoothstep(.02,.35,d.y);
  /* stars */
  vec3 q=d*170., id=floor(q); float h=fract(sin(dot(id,vec3(12.9,78.2,37.7)))*43758.5); float st=smoothstep(.45,.0,length(fract(q)-.5))*step(.987,h);
  c+=vec3(.9,.95,1.)*st*(.5+.5*sin(uTime*3.+h*900.))*mix(up*.5,1.6,uSpace)*(h>.996?2.5:1.);
  /* ringed neighbour planet */
  vec3 mc=normalize(vec3(-uSun.z*.8-uSun.x*.75,.34,uSun.x*.8-uSun.z*.75)), mn; float mh=moonHit(d,mc,.155,mn);
  float ml=max(dot(mn,uSun),0.); vec4 mt=textureLod(uNZ,vec2(mn.y*.9,mn.x*.12),1.);
  c=mix(c,c*.35+mix(${gl3('#e08a6a')},${gl3('#ffe3b8')},mt.r)*(ml*1.25+.04),mh*.96);
  vec3 rn=normalize(vec3(.35,.86,.32)); float rt=dot(mc,rn)/dot(d,rn); vec3 rp=d*rt-mc; float rr=length(rp), front=step(rt,1.);
  float ring=smoothstep(.20,.21,rr)*smoothstep(.34,.33,rr)*(.35+.65*textureLod(uNZ,vec2(rr*7.,.3),0.).r)*step(0.,rt); c+=${gl3('#ffd9b0')}*ring*.55*max(front,1.-mh);
  /* aurora */
  float az=atan(d.x,d.z); float ay=d.y*2.6; float cu=textureLod(uNZ,vec2(az*.32+uTime*.004,.2),0.).r; float band=exp(-sq((ay-.55-cu*.8)*3.2));
  float ray=textureLod(uNZ,vec2(az*2.4+uTime*.01,ay*.05),1.).a; c+=mix(${gl3('#2fffb2')},${gl3('#58a8ff')},clamp(ay-.6,0.,1.))*band*ray*ray*.42*smoothstep(.05,.2,d.y);
  /* thin high cloud */
  if(d.y>.01){ vec2 cp=d.xz/(d.y+.12); float cl=texture2D(uNZ,cp*.09+uTime*.0008).r*.65+texture2D(uNZ,cp*.31).a*.35; cl=smoothstep(.55,.85,cl)*smoothstep(.01,.2,d.y)*(1.-uSpace); float s=max(dot(d,uSun),0.); c=mix(c,mix(${gl3('#8fb9c9')},${gl3('#ffc79a')},pow(s,3.))*1.05,cl*.5); }
  float s=dot(d,uSun); c+=${gl3('#ffe2b8')}*smoothstep(.9988,.9994,s)*14.;
  gl_FragColor=vec4(c,1.); }` }));
    m.frustumCulled = false; m.renderOrder = 10; this.scene.add(m);
  }

  /* ---------- things to smash ---------- */
  geo(parts) {
    const P = [], Nn = [], C = [], M = [];
    for (const [g, o] of parts) {
      let q = g.index ? g.toNonIndexed() : g; const m = new THREE.Matrix4(), e = new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0);
      m.compose(V3(o.x || 0, o.y || 0, o.z || 0), new THREE.Quaternion().setFromEuler(e), V3(o.sx || 1, o.sy || 1, o.sz || 1));
      q = q.clone().applyMatrix4(m); if (!o.smooth) q.computeVertexNormals();
      const p = q.attributes.position.array, n = q.attributes.normal.array, c = lin(o.c || '#ffffff');
      for (let i = 0; i < p.length; i++) { P.push(p[i]); Nn.push(n[i]); }
      for (let i = 0; i < p.length / 3; i++) { C.push(...c); M.push(o.m || 0, o.e || 0); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aM', new THREE.Float32BufferAttribute(M, 2)); return g;
  }
  shapes() {
    const T = THREE, cone = (r, h, n) => new T.ConeGeometry(r, h, n || 7), cyl = (a, b, h, n) => new T.CylinderGeometry(a, b, h, n || 6), box = (x, y, z) => new T.BoxGeometry(x, y, z), oct = r => new T.OctahedronGeometry(r), ico = (r, d) => new T.IcosahedronGeometry(r, d || 0);
    const shard = (x, z, r, h, rx, rz, c, e, m) => [cyl(.02, r, h * .32, 5), { x, z, y: 0, c, e, m, rx, rz }] && [this.shardG || (this.shardG = this.shardGeo()), { x, z, sx: r, sy: h, sz: r, rx, rz, c, e, m }];
    return [
      this.geo([[cyl(.05, .09, .4), { y: .2, c: '#3b2a3a' }], [cone(.5, .46, 7), { y: .44, c: '#0f5a4a' }], [cone(.38, .4, 7), { y: .64, c: '#177a58', ry: .5 }], [cone(.24, .34, 7), { y: .83, c: '#39b271', ry: 1 }], [ico(.055), { y: 1, c: '#a8ffd0', e: 2.6 }], [ico(.04), { x: .36, y: .3, z: .12, c: '#7dffd0', e: 2.6 }], [ico(.04), { x: -.24, y: .42, z: .28, c: '#ffe08a', e: 2.6 }], [ico(.04), { x: .05, y: .36, z: -.42, c: '#7dffd0', e: 2.6 }]]),
      this.geo([[cyl(.045, .1, .8, 7), { y: .4, c: '#5e8f86', rz: .04 }], [new T.SphereGeometry(.5, 10, 5, 0, 6.3, 0, 1.6), { y: .7, sy: .6, c: '#e0527a' }], [cyl(.47, .1, .08, 10), { y: .68, c: '#8dffd6', e: 1.3 }], [ico(.06), { x: .22, y: .95, z: .1, c: '#ffd9e6', e: .9 }], [ico(.05), { x: -.2, y: .94, z: .18, c: '#ffd9e6', e: .9 }], [ico(.05), { x: -.05, y: .98, z: -.2, c: '#ffd9e6', e: .9 }]]),
      this.geo([[box(.3, .16, .86), { y: .08, c: '#b2432f' }], [cone(.21, .3, 4), { y: .09, z: .55, rx: 1.57, ry: 0, sx: 1, sz: .55, c: '#b2432f' }], [box(.24, .04, .8), { y: .18, c: '#f0d2a0' }], [box(.18, .12, .2), { y: .26, z: -.3, c: '#fff1d8', e: .5 }], [cyl(.012, .018, .86, 5), { y: .57, z: .05, c: '#5a3c2c' }], [cone(.36, .62, 3), { y: .64, z: .02, sx: .16, c: '#fff4e2', ry: .52 }], [cone(.22, .4, 3), { y: .46, z: .42, sx: .16, c: '#ffcf9a', ry: .52 }], [ico(.03), { y: 1, z: .05, c: '#ffe08a', e: 3 }]]),
      this.geo([[cyl(.3, .5, .55, 7), { y: .27, c: '#4a5a66' }], [cyl(.24, .33, .3, 6), { y: .66, x: .04, ry: .4, c: '#5c6e78' }], [cyl(.12, .24, .22, 6), { y: .89, x: .06, c: '#6e9c74' }], [cyl(.505, .52, .06, 9), { y: .03, c: '#4ff2e0', e: 1 }], [cyl(.1, .17, .4, 5), { x: .42, y: .2, z: .2, c: '#43525e' }]]),
      this.geo([shard(0, 0, .2, 1, .05, .08, '#ff7ad0', .28, 3), shard(.24, .1, .13, .66, .25, -.45, '#8f7bff', .28, 3), shard(-.22, .12, .14, .72, .2, .45, '#54e0ff', .28, 3), shard(.05, -.26, .12, .55, -.5, 0, '#ffa0dc', .28, 3), shard(-.12, .3, .09, .4, .55, .15, '#c08bff', .28, 3)]),
      this.geo([shard(0, 0, .42, 1, .03, -.05, '#a06bff', .22, 3), shard(.34, .1, .2, .5, .1, -.4, '#54e0ff', .3, 3), shard(-.32, -.12, .22, .56, -.1, .38, '#ff6fd0', .3, 3)]),
      this.geo([[0, 0, .2, 1], [.3, .05, .17, .72], [-.28, .1, .18, .82], [.12, .3, .16, .56], [-.1, -.3, .17, .64], [.3, -.26, .14, .4], [-.36, -.2, .13, .34]].flatMap(([x, z, r, h]) => [[cyl(r, r * 1.05, h, 6), { x, z, y: h / 2, c: '#3a3036' }], [cyl(r * .9, r * .9, .02, 6), { x, z, y: h + .01, c: '#6d5a5c' }], [cyl(r * 1.03, r * 1.08, .05, 6), { x, z, y: h * .3, c: '#ff5a1c', e: 1.1 }]])),
      this.geo([[cyl(.16, .5, .85, 8), { y: .42, c: '#2c2025' }], [cyl(.17, .16, .06, 8), { y: .86, c: '#ff7a24', e: 3.4 }], [cone(.13, .2, 7), { y: .97, c: '#ffd36a', e: 3.6 }], [box(.05, .7, .05), { x: .27, y: .42, rz: .43, c: '#ff5a1c', e: 2 }], [box(.05, .6, .05), { x: -.2, y: .4, z: .2, rz: -.36, rx: -.3, c: '#ff5a1c', e: 2 }]]),
      this.geo([[box(1, .94, 1), { y: .47, c: '#22334a', m: 2 }], [box(1.06, .025, 1.06), { y: .945, c: '#28e6ff', e: 1.6 }], [box(.5, .07, .4), { y: .98, x: .1, c: '#33465e' }], [box(.03, .16, .03), { x: -.3, y: 1.02, z: .2, c: '#ff4f9a', e: 2.6 }]]),
      this.geo([[box(1, .55, 1), { y: .275, c: '#1c2b44', m: 2 }], [box(.74, .3, .74), { y: .7, c: '#263a58', m: 2 }], [box(.46, .12, .46), { y: .91, c: '#30486c', m: 2 }], [box(1.05, .012, 1.05), { y: .553, c: '#ff3f97', e: 1.7 }], [box(.79, .012, .79), { y: .853, c: '#7d6bff', e: 1.9 }], [cyl(.012, .03, .16, 5), { y: 1.03, c: '#cfe6ff' }], [ico(.03), { y: 1.11, sy: .3, c: '#ff5a6a', e: 4 }]]),
      this.geo([[cone(.36, 1, 5), { y: .5, c: '#bfeaff', m: 4 }], [cone(.22, .62, 5), { x: .3, y: .3, z: .1, rz: -.22, c: '#8fd8fb', m: 4 }], [cone(.2, .52, 4), { x: -.28, y: .25, z: .14, rz: .26, c: '#dff6ff', m: 4 }], [cone(.18, .4, 4), { x: .02, y: .19, z: -.32, rx: -.3, c: '#8fd8fb', m: 4 }]]),
      this.geo([[box(.42, 1, .3), { y: .46, rz: .2, ry: .4, c: '#d5f3ff', m: 4 }], [box(.3, .66, .26), { x: .3, y: .28, rz: -.34, ry: 1, c: '#9adcf8', m: 4 }], [box(.24, .5, .3), { x: -.3, y: .2, z: .1, rz: .5, c: '#b7e8fb', m: 4 }]]),
      this.geo([[oct(.5), { y: .36, sy: 1.3, sx: .62, sz: .62, c: '#0a070b', m: 5 }], [oct(.3), { x: .34, y: .1, sy: 1, sx: .5, sz: .5, rz: -.4, c: '#0a070b', m: 5 }], [oct(.3), { x: -.32, y: .08, z: .16, sy: .9, sx: .5, sz: .5, rz: .45, c: '#0a070b', m: 5 }], [box(.1, 1.1, .035), { y: .4, z: .0, sx: 5, rz: 0, sy: .55, c: '#ff1f3c', e: 2.4 }], [ico(.09), { y: 1.05, sy: .4, c: '#ff3b4e', e: 5 }]])
    ];
  }
  shardGeo() { // hexagonal crystal, base at 0, tip at 1
    const g = new THREE.CylinderGeometry(1, .72, .74, 6).translate(0, .37, 0), t = new THREE.ConeGeometry(1, .26, 6).translate(0, .87, 0), a = g.toNonIndexed(), b = t.toNonIndexed(), o = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) { const x = a.attributes[k].array, y = b.attributes[k].array, z = new Float32Array(x.length + y.length); z.set(x); z.set(y, x.length); o.setAttribute(k, new THREE.BufferAttribute(z, 3)); }
    return o;
  }
  initObjects() {
    const cap = this.cap = 2600; this.range = this.low ? 1150 : 1500; this.slot = new Int32Array(ON * ON); this.objs = [];
    const mat = this.mat({
      u: { uFar: { value: this.range } },
      v: `attribute vec3 aC; attribute vec2 aM; attribute vec4 iA; attribute vec4 iB; uniform float uFar; uniform sampler2D uNT; uniform vec4 uFront;
varying vec3 vN,vB,vC,vL; varying vec4 vM;
void main(){
  vec3 p=position; float ds=length(iA.xz-uP.xz), gr=smoothstep(uFar,uFar-260.,ds)*iB.w; p.xz*=iA.w; p.y*=iB.y; vL=p; p*=gr;
  float c=cos(iB.x), s=sin(iB.x); mat2 R=mat2(c,-s,s,c); p.xz=R*p.xz; vec3 n=normal; n.xz=R*(n.xz/iA.w); n.y/=iB.y; vN=normalize(n);
  /* things lean away as the wave closes in */
  vec2 aw=iA.xz-uP.xz; float ne=uFront.w*exp(-max(length(aw)-20.,0.)/55.); vec2 ad=normalize(aw+.001); float k=position.y*position.y*ne; p.xz+=ad*k*iB.y*.34; p.xz+=k*sin(uTime*47.+iB.z*50.+vec2(0.,1.7))*1.4;
  vB=bend(iA.xyz+p); vC=aC; vM=vec4(aM,iB.z,position.y); 
  vM.w=position.y+floor(texture2D(uNT,(iA.xz+4.)/8192.).z*15.+.5)*4.;
  gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `uniform sampler2D uNZ; uniform vec4 uFront; varying vec3 vN,vB,vC,vL; varying vec4 vM;
void main(){
  vec3 n=normalize(vN), V=normalize(cameraPosition-vB); float sh=floor(vM.w/4.)/15., y=vM.w-floor(vM.w/4.)*4., mt=floor(vM.x+.5), sd=vM.z; float dist=length(cameraPosition-vB);
  vec3 c=vC*(.84+.32*sd), em=vC*vM.y*(.85+.15*sin(uTime*2.+sd*40.)); float ndl=max(dot(n,uSun),0.), fr=pow(1.-max(dot(n,V),0.),3.); sh=mix(sh,1.,smoothstep(.3,1.2,y)*.6);
  vec3 amb=mix(${gl3('#2b4a5a')},${gl3('#8fc4dc')},n.y*.5+.5)*.55; float ao=mix(.42,1.,smoothstep(0.,.3,y));
  vec3 o=c*(${SUNL}*ndl*sh*2.7+amb)*ao*mix(vec3(1.),vec3(.14,.2,.32),uDusk)+skyCol(reflect(-V,n))*fr*.18;
  if(mt==2.){
    float ax=step(.5,abs(n.x)), roof=step(.7,abs(n.y)); vec2 u=vec2(mix(vL.x,vL.z,step(abs(vL.x),abs(vL.z)*.999)),vL.y);
    u.x=abs(vL.x)>abs(vL.z)?vL.z:vL.x; vec2 g=u/vec2(2.3,3.4), id=floor(g), f=fract(g); float h=fract(sin(dot(id+sd*91.,vec2(41.3,289.1)))*43758.5), fl=fract(sin((id.y+sd*37.)*91.7)*4375.5);
    float w=smoothstep(.12,.2,f.x)*smoothstep(.88,.8,f.x)*smoothstep(.18,.28,f.y)*smoothstep(.86,.76,f.y); w=mix(w,.42,smoothstep(260.,800.,dist));
    vec3 hc=sd<.33?${gl3('#ffb765')}:sd<.66?${gl3('#54dcff')}:${gl3('#ff7ac2')}; hc=mix(hc,${gl3('#ffe9c4')},step(.7,h)); float on=mix(step(.42,h),1.,step(.86,fl));
    o+=skyCol(reflect(-V,n))*.22*(1.-roof); em+=hc*w*on*(1.-roof)*(.8+.9*h);
  } else if(mt==3.){
    vec3 ir=.5+.5*cos(6.283*(vec3(0.,.33,.67)+dot(n,V)*1.1+sd+y*.3)); o=mix(o,ir*vC*1.5,.3)+skyCol(reflect(-V,n))*(.2+fr*.8); em+=mix(vC,ir,.45)*(.16+fr*1.1)+vC*max(dot(-V,uSun),0.)*.5;
    o+=${SUNL}*pow(max(dot(reflect(-uSun,n),V),0.),30.)*2.5*sh;
  } else if(mt==4.){
    o=mix(o,skyCol(reflect(-V,n)),.18+.5*fr); em+=${gl3('#2bb8ff')}*(.05+.22*(1.-y)*(1.-ndl))+${SUNL}*pow(max(dot(reflect(-uSun,n),V),0.),24.)*2.*sh;
  } else if(mt==5.){ o+=skyCol(reflect(-V,n))*(.12+.7*fr); em+=${gl3('#ff1f3c')}*fr*.5; }
  vec2 wd=vB.xz-uFront.xy; o+=(c+.04)*uEC[int(uFront.z)]*uFront.w*exp(-dot(wd,wd)/9000.)*1.5;
  gl_FragColor=vec4(fog(o+em,vB),1.); }` });
    this.shapes().forEach((g, t) => {
      const ig = new THREE.InstancedBufferGeometry(); for (const k in g.attributes) ig.setAttribute(k, g.attributes[k]);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
      ig.setAttribute('iA', a); ig.setAttribute('iB', b); ig.instanceCount = 0;
      const m = new THREE.Mesh(ig, mat); m.frustumCulled = false; this.scene.add(m); this.objs.push({ m, ig, a, b, n: 0 });
    });
    this.lastCell = null;

    /* Cores: a hovering star and a beam to steer by */
    const inst = (g, cap, mat) => { const ig = new THREE.InstancedBufferGeometry(); if (g.index) ig.setIndex(g.index); for (const k in g.attributes) ig.setAttribute(k, g.attributes[k]); ig.setAttribute('iA', this.cA); const m = new THREE.Mesh(ig, mat); m.frustumCulled = false; this.scene.add(m); ig.instanceCount = 0; return m; };
    this.cA = new THREE.InstancedBufferAttribute(new Float32Array(48 * 4), 4); this.cA.setUsage(THREE.DynamicDrawUsage);
    const orb = this.geo([[new THREE.IcosahedronGeometry(9, 0), { e: 1, m: 0 }], [new THREE.TorusGeometry(17, .8, 5, 28), { rx: 1.2, m: 1, e: 1 }], [new THREE.TorusGeometry(23, .5, 5, 32), { rx: 1.9, ry: .5, m: 1, e: 1 }]]);
    this.orbs = inst(orb, 48, this.mat({
      v: `attribute vec2 aM; attribute vec4 iA; varying vec3 vN,vB,vC; varying float vM; void main(){ float t=uTime*(aM.x>.5?.7:1.6)+iA.x; float c=cos(t),s=sin(t); vec3 p=position,n=normal; p.xz=mat2(c,-s,s,c)*p.xz; n.xz=mat2(c,-s,s,c)*n.xz; c=cos(t*.6);s=sin(t*.6); p.xy=mat2(c,-s,s,c)*p.xy; n.xy=mat2(c,-s,s,c)*n.xy; p*=1.+.08*sin(uTime*5.); vec3 w=iA.xyz+p; w.y+=sin(uTime*2.+iA.z)*2.; vB=bend(w); vN=n; vC=uEC[int(iA.w)]; vM=aM.x; gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `varying vec3 vN,vB,vC; varying float vM; void main(){ vec3 V=normalize(cameraPosition-vB); float f=max(dot(normalize(vN),V),0.); gl_FragColor=vec4(mix(vC*2.2+.35*f,vC*2.6+.6,vM),1.); }` }));
    const beam = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, .5, 0);
    this.beams = inst(beam, 48, this.mat({
      p: { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide },
      v: `attribute vec4 iA; varying vec3 vC; varying vec3 vN2; varying float vY; varying vec3 vB; void main(){ vec3 p=position; vY=p.y; float d=length(iA.xz-uP.xz); p.xz*=5.+d*.006+sin(uTime*4.+iA.x)*.6; p.y*=820.; p.y-=26.; vB=bend(iA.xyz+p); vN2=vec3(position.x,0.,position.z); vC=uEC[int(iA.w)]; gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `varying vec3 vC; varying vec3 vN2; varying float vY; varying vec3 vB; void main(){ vec3 V=cameraPosition-vB; V.y=0.; float d=length(V); float f=abs(dot(normalize(vN2),V/d)); float a=pow(f,2.5)*pow(max(1.-vY,0.),1.6)*(.8+.2*sin(vY*90.-uTime*14.)); gl_FragColor=vec4(vC*a*1.15*smoothstep(2600.,1500.,d)*smoothstep(20.,90.,d),1.); }` }));
    this.beams.renderOrder = 6;
  }
  fillObjects(px, pz, fx, fz, force) {
    const w = this.w, ci = Math.floor(px / OC), cj = Math.floor(pz / OC), key = ci + ',' + cj + ',' + Math.round(Math.atan2(fx, fz) * 6); if (key === this.lastCell && !force) return; this.lastCell = key;
    const R = this.range, c = Math.ceil(R / OC), S = this.slot; S.fill(0); for (const o of this.objs) o.n = 0;
    for (let j = cj - c; j <= cj + c; j++) for (let i = ci - c; i <= ci + c; i++) {
      const ii = i & 255, jj = j & 255, k = jj * ON + ii, t = w.oT[k]; if (t < 0 || w.dead[k]) continue;
      const x = w.oX[k] + (i - ii) * OC, z = w.oZ[k] + (j - jj) * OC, dx = x - px, dz = z - pz, d2 = dx * dx + dz * dz; if (d2 > R * R) continue;
      if (dx * fx + dz * fz < -110 + Math.sqrt(d2) * .12 && d2 > 8100) continue;
      const o = this.objs[t], n = o.n; if (n >= this.cap) continue; const A = o.a.array, B = o.b.array, q = n * 4;
      A[q] = x; A[q + 1] = w.oy(k); A[q + 2] = z; A[q + 3] = w.oW[k]; B[q] = w.oR[k]; B[q + 1] = w.oH[k]; B[q + 2] = w.oS[k]; B[q + 3] = 1; S[k] = t * 4096 + n + 1; o.n++;
    }
    for (const o of this.objs) { o.ig.instanceCount = o.n; if (o.n) { o.a.clearUpdateRanges(); o.b.clearUpdateRanges(); o.a.addUpdateRange(0, o.n * 4); o.b.addUpdateRange(0, o.n * 4); o.a.needsUpdate = o.b.needsUpdate = true; } }
    this.fillCores(px, pz);
  }
  fillCores(px, pz) {
    let n = 0; const A = this.cA.array;
    for (const co of this.w.cores) {
      if (co.dead || n >= 48) continue; const x = co.x + Math.round((px - co.x) / WORLD) * WORLD, z = co.z + Math.round((pz - co.z) / WORLD) * WORLD;
      if (Math.hypot(x - px, z - pz) > 2600) continue; A[n * 4] = x; A[n * 4 + 1] = this.w.h(x, z) + 26; A[n * 4 + 2] = z; A[n * 4 + 3] = co.e; n++;
    }
    this.cA.needsUpdate = true; this.orbs.geometry.instanceCount = this.beams.geometry.instanceCount = n;
  }
  hide(x, z) {
    const k = (Math.floor(z / OC) & 255) * ON + (Math.floor(x / OC) & 255), s = this.slot[k]; if (!s) return; this.slot[k] = 0;
    const o = this.objs[(s - 1) >> 12], i = (s - 1) & 4095; o.b.array[i * 4 + 3] = 0; o.b.addUpdateRange(i * 4, 4); o.b.needsUpdate = true;
  }

  /* ---------- the wave ---------- */
  initWave() {
    const S = 140, T = 30, pos = [], idx = [];
    for (let j = 0; j <= T; j++) for (let i = 0; i <= S; i++) pos.push(i / S * 2 - 1, j / T, 0);
    for (let j = 0; j < T; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.wu = { uWP: { value: V3(0, 0, 0) }, uWF: { value: new THREE.Vector2(0, 1) }, uWS: { value: new THREE.Vector4(10, 100, 0, 0) }, uE0: { value: 0 }, uE1: { value: 0 }, uEM: { value: 1 } };
    const wm = solid => this.mat({
      u: this.wu, p: { side: THREE.DoubleSide, transparent: !solid },
      v: `uniform vec3 uWP; uniform vec2 uWF; uniform vec4 uWS; uniform sampler2D uNZ; varying vec3 vB,vN; varying vec3 vS; varying float vA;
vec2 prof(float t,float c){
  vec2 P[8]; P[0]=vec2(-2.5,-.04); P[1]=vec2(-1.55,.16); P[2]=vec2(-.8,.6); P[3]=vec2(-.12,.98); P[4]=vec2(.12+.5*c,1.02); P[5]=vec2(.16+.62*c,.74-.06*c); P[6]=vec2(.12+.04*c,.34); P[7]=vec2(.62,-.05);
  float x=clamp(t,0.,.9999)*7.; int i=int(x); float f=x-float(i); vec2 a=P[max(i-1,0)],b=P[i],d=P[i+1],e=P[min(i+2,7)];
  return .5*((2.*b)+(-a+d)*f+(2.*a-5.*b+4.*d-e)*f*f+(-a+3.*b-3.*d+e)*f*f*f); }
vec3 wp(float s,float t){
  float as=abs(s), T=uTime, W=uWS.y;
  float al=as*W/112., H=uWS.x*(.55+.92*smoothstep(.15,.66,al))*(1.-smoothstep(.62,1.,as));
  vec4 n=textureLod(uNZ,vec2(s*1.3+T*.05,t*.35-T*.16),0.); H*=1.+(n.r-.5)*.9*smoothstep(.05,.3,al);
  vec2 q=prof(t,smoothstep(.16,.7,al)); q.y+=(n.a-.45)*.10*smoothstep(.1,.5,t)*smoothstep(.04,.2,al);
  float f=q.x*max(H,1.)-pow(as,1.6)*W*.5; float l=s*W;
  vec2 r=vec2(-uWF.y,uWF.x), xz=uWP.xz+uWF*f+r*l; return vec3(xz.x,hAt(xz)+q.y*H,xz.y); }
void main(){
  float s=position.x,t=position.y; vec3 p=wp(s,t), a=wp(s+.012,t)-p, b=wp(s,min(t+.02,1.))-wp(s,max(t-.02,0.)); vN=normalize(cross(a,b)+1e-5);
  vS=vec3(s*uWS.y,t,abs(s)); vA=(1.-smoothstep(.72,.98,abs(s)))*smoothstep(0.,.16,t)*smoothstep(1.,.93,t); vB=bend(p); gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `uniform sampler2D uNZ; uniform vec4 uWS; uniform float uE0,uE1,uEM; varying vec3 vB,vN; varying vec3 vS; varying float vA;
vec3 el(int e,vec3 n,vec3 V,float fr,float ndl,float lip,vec4 a,vec4 b){
  float t=vS.y, T=uTime, back=max(dot(-V,uSun),0.); vec3 c;
  if(e==0){ float lf=smoothstep(.44,.66,b.a*.7+a.r*.35); c=mix(${gl3('#06261f')},${gl3('#2f9a4f')},lf)*(.5+ndl*1.5); c=mix(c,${gl3('#a6d34a')}*(.3+ndl),smoothstep(.62,.8,b.r)*.7); c+=${gl3('#4dffa0')}*(smoothstep(.04,.0,abs(b.a-.52))*.75+lip*.5)+mix(${gl3('#ffd36a')},${gl3('#ff7ab0')},step(.5,a.b))*smoothstep(.965,1.,b.b)*3.; }
  else if(e==1){ c=mix(${gl3('#02405c')},${gl3('#12b7c4')},smoothstep(.1,.62,t+.25*(a.r-.5)))*(.55+ndl*1.2); c+=${gl3('#2ff0d8')}*(back*back*1.1+.22)*smoothstep(.2,.6,t); c=mix(c,skyCol(reflect(-V,n)),fr*.55); c=mix(c,vec3(.86,.96,.96)*(.62+ndl*.6),smoothstep(.55,.82,a.a*.5+b.r*.35+lip*.42)); }
  else if(e==2){ vec3 ir=.5+.5*cos(6.283*(vec3(.0,.33,.67)+a.r*1.4+dot(n,V)*.8+vS.x*.006)); float ed=smoothstep(.16,.0,b.g); c=mix(${gl3('#6a2fa8')},ir,.5)*(.3+ndl*.85)+skyCol(reflect(-V,n))*(.10+fr*.6); c+=mix(${gl3('#ff7ad8')},ir,.5)*(ed*1.1+lip*.6)+ir*step(.985,b.b)*4.; }
  else if(e==3){ float ck=smoothstep(.34,.0,a.g+(b.r-.5)*.3), hot=clamp(ck+lip*.9+smoothstep(.55,.8,b.a)*.35,0.,1.5); c=mix(${gl3('#1a0d0c')},${gl3('#4a1c12')},b.r)*(.4+ndl); c+=mix(${gl3('#ff2600')},${gl3('#ffcf4a')},smoothstep(.35,1.2,hot))*hot*hot*1.9; }
  else if(e==4){ float r1=abs(a.r-.5), r2=abs(b.a-.55); float z=smoothstep(.035,.0,r1)+smoothstep(.03,.0,r2)*.7; float fl=.6+.4*step(.4,fract(sin(floor(T*22.)*12.9)*437.)); z*=.35+.65*smoothstep(.12,.55,t); c=mix(${gl3('#070a2c')},${gl3('#3426a8')},t*.8+.35*(a.r-.2))*(.6+ndl*.6)+${gl3('#5a48f0')}*(fr*.45+.05); c+=mix(${gl3('#6a5bff')},${gl3('#a8f0ff')},z)*z*fl*1.9+${gl3('#38c8ff')}*lip*.62; }
  else { c=mix(${gl3('#1c79b8')},${gl3('#d4e8f2')},smoothstep(.32,.86,a.r*.55+b.r*.4+t*.28))*(.34+ndl*1.0)+${gl3('#38b6f2')}*(1.-ndl)*.16; c=mix(c,${gl3('#1b86c4')},smoothstep(.10,.0,b.g)*.3); c=mix(c,vec3(.8,.9,.96)*(.4+ndl),smoothstep(.5,.75,b.a)*.5); c+=vec3(.8,.95,1.)*(lip*.28+step(.985,b.b)*1.6); }
  return c; }
void main(){
  vec3 V=normalize(cameraPosition-vB), n=normalize(vN); if(dot(n,V)<0.) n=-n; float fr=pow(1.-max(dot(n,V),0.),3.), t=vS.y, T=uTime;
  vec2 u=vec2(vS.x/62.,t*1.5-T*.62), v=vec2(vS.x/23.+.3,t*3.4-T*1.35); vec4 a=texture2D(uNZ,u), b=texture2D(uNZ,v+a.r*.12);
  n=normalize(n+vec3(a.r-.5,b.a-.5,b.r-.5)*.7); float ndl=max(dot(n,uSun),0.), lip=exp(-sq((t-.56)/.085))*(.55+.9*b.r);
  float wipe=smoothstep(-.12,.12,uEM*1.5-vS.z-.12+(a.r-.5)*.5); vec3 c=el(int(uE1),n,V,fr,ndl,lip,a,b); if(wipe<.995) c=mix(el(int(uE0),n,V,fr,ndl,lip,a,b)+uEC[int(uE1)]*4.*wipe*(1.-wipe),c,wipe);
  float ov=uWS.z; if(ov>0.){ float g=smoothstep(.5,.0,abs(fract(vS.x*.012-T*1.6)-.5))*.0+smoothstep(.45,.75,b.a); c=mix(c,${gl3('#ffd884')}*(1.1+2.4*g+2.*lip),ov*.62); }
  float hz=smoothstep(.06,.4,vS.z), dt=vA*mix(.94,1.,hz); float al=clamp(dt*1.35-(1.-dt)*(b.r*.9),0.,1.);
  if(${solid ? 'al<.995' : 'al<.02||al>=.995'}) discard; gl_FragColor=vec4(fog(c,vB),${solid ? '1.' : 'al'}); }` });
    this.wave = new THREE.Group(); [1, 0].forEach(s => { const m = new THREE.Mesh(g, wm(s)); m.frustumCulled = false; m.renderOrder = s ? -5 : 2; this.wave.add(m); }); this.scene.add(this.wave);
  }

  /* ---------- the rider ---------- */
  initRider() {
    const T = THREE, mat = this.rmat = this.mat({
      u: { uGl: { value: V3(1, .5, .2) } },
      v: `attribute vec3 aC; attribute vec2 aM; varying vec3 vN,vB,vC; varying vec2 vM; void main(){ vec4 w=modelMatrix*vec4(position,1.); vB=bend(w.xyz); vN=normalize(mat3(modelMatrix)*normal); vC=aC; vM=aM; gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `uniform vec3 uGl; varying vec3 vN,vB,vC; varying vec2 vM; void main(){ vec3 n=normalize(vN),V=normalize(cameraPosition-vB); float ndl=max(dot(n,uSun),0.), fr=pow(1.-max(dot(n,V),0.),2.5);
 vec3 c=vC*(${SUNL}*ndl*2.6+mix(${gl3('#33505e')},${gl3('#9fcfe2')},n.y*.5+.5)*.75)+uGl*max(-n.y,0.)*vC*1.2+mix(uGl,vec3(1.,.85,.7),.35)*fr*1.0; if(vM.x>.5) c=vC*uGl*vM.y+vM.y*.25; else c+=vC*vM.y; gl_FragColor=vec4(c,1.); }` });
    const mk = p => new T.Mesh(this.geo(p), mat), cap = (r, l) => new T.CapsuleGeometry(r, l, 3, 9), suit = '#1b2836', coral = '#ff4326', dark = '#0d141d';
    const R = this.rider = new T.Group(); this.scene.add(R); R.scale.setScalar(2.5); const B = this.body = new T.Group(); R.add(B);
    /* a slab of the meteor for a board */
    const rock = new T.IcosahedronGeometry(1, 2), pa = rock.attributes.position; for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), k = 1 + .16 * Math.sin(x * 7 + z * 5) * Math.cos(y * 6 + z * 3); pa.setXYZ(i, x * k, y * k, z * k); }
    const bd = this.board = mk([[rock, { sx: .62, sy: .15, sz: 1.9, c: '#3a2c30' }], [rock, { sx: .54, sy: .12, sz: 1.75, y: -.07, c: '#ffffff', m: 1, e: 1.5 }], [new T.BoxGeometry(.05, .03, 2.6), { y: .15, x: .2, c: '#ffffff', m: 1, e: 1.6 }], [new T.BoxGeometry(.05, .03, 2.6), { y: .15, x: -.2, c: '#ffffff', m: 1, e: 1.6 }]]); B.add(bd);
    this.torso = mk([[cap(.33, .5), { c: suit, smooth: 1 }], [cap(.35, .16), { y: .14, c: coral, smooth: 1 }], [new T.BoxGeometry(.3, .52, .24), { x: .33, y: .08, c: dark }], [new T.BoxGeometry(.05, .3, .1), { x: .49, y: .08, c: '#ffffff', m: 1, e: 2 }]]);
    this.head = mk([[new T.SphereGeometry(.36, 14, 10), { c: coral, smooth: 1 }], [new T.SphereGeometry(.3, 12, 8), { z: .1, y: .0, sx: .9, sy: .62, c: '#ffffff', m: 1, e: 1.7, smooth: 1 }], [new T.BoxGeometry(.09, .16, .56), { y: .34, c: '#fff1dc' }]]);
    B.add(this.torso, this.head);
    const limb = (r, c) => { const m = mk([[new T.CapsuleGeometry(r, 1 - r * 2 > 0 ? 1 - r : .5, 3, 8), { c, smooth: 1 }]]); B.add(m); return m; };
    this.limbs = { t1: limb(.17, suit), s1: limb(.14, coral), t2: limb(.17, suit), s2: limb(.14, coral), a1: limb(.13, coral), f1: limb(.115, suit), a2: limb(.13, coral), f2: limb(.115, suit) };
    this.crouch = .4;
    /* trails: two light lines and a scarf */
    const rib = (n, w, col, add) => {
      const g = new T.BufferGeometry(), p = new T.BufferAttribute(new Float32Array(n * 6), 3), a = new T.BufferAttribute(new Float32Array(n * 2), 1), id = []; p.setUsage(T.DynamicDrawUsage); a.setUsage(T.DynamicDrawUsage); g.setAttribute('position', p); g.setAttribute('aA', a);
      for (let i = 0; i < n - 1; i++) { const q = i * 2; id.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } g.setIndex(id);
      const m = new T.Mesh(g, this.mat({ u: { uCol: { value: V3(...lin(col)) } }, p: add ? { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide } : { side: T.DoubleSide }, v: `attribute float aA; varying float vA; varying vec3 vB; void main(){ vA=aA; vB=bend(position); gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`, f: add ? `uniform vec3 uCol; varying float vA; varying vec3 vB; void main(){ gl_FragColor=vec4(uCol*vA*vA*2.4+vA*vA*.35,1.); }` : `uniform vec3 uCol; varying float vA; varying vec3 vB; void main(){ vec3 n=normalize(cross(dFdx(vB),dFdy(vB))); gl_FragColor=vec4(uCol*(.55+1.5*abs(dot(n,uSun)))+uCol*.35,1.); }` }));
      m.frustumCulled = false; m.renderOrder = add ? 5 : 3; this.scene.add(m); return { m, p, a, n, w, pts: [] };
    };
    this.tr = [rib(46, .32, '#ffffff', 1), rib(46, .32, '#ffffff', 1)]; this.scarf = rib(18, .5, '#ff3b30', 0);
  }
  ribbon(r, x, y, z, rx, rz, reset, taper) {
    const P = r.pts; if (reset) P.length = 0; P.unshift([x, y, z, rx, rz]); while (P.length < r.n) P.push(P[P.length - 1]); if (P.length > r.n) P.pop();
    const p = r.p.array, a = r.a.array; for (let i = 0; i < r.n; i++) { const q = P[i], k = 1 - i / (r.n - 1), w = r.w * (taper ? .35 + .65 * k : k); p[i * 6] = q[0] - q[3] * w; p[i * 6 + 1] = q[1]; p[i * 6 + 2] = q[2] - q[4] * w; p[i * 6 + 3] = q[0] + q[3] * w; p[i * 6 + 4] = q[1] + (taper ? w * .5 : 0); p[i * 6 + 5] = q[2] + q[4] * w; a[i * 2] = a[i * 2 + 1] = k; }
    r.p.needsUpdate = r.a.needsUpdate = true;
  }
  pose(S, dt) {
    const L = this.limbs, air = !S.grounded && S.state !== 'fall', want = S.dive ? 1 : air ? .12 : .42; this.crouch += (want - this.crouch) * Math.min(1, dt * 11); const c = this.crouch, t = this.U.uTime.value;
    const lean = clamp(S.steer, -1, 1), hip = V3(-lean * .22, 1.42 - c * .56, -.12 - c * .1), f1 = V3(0, .2, .82), f2 = V3(0, .2, -.86);
    const kn = (a, b, out) => { const m = a.clone().add(b).multiplyScalar(.5), d = a.distanceTo(b), k = Math.sqrt(Math.max(.02, .75 * .75 - d * d * .25)); m.x += k * out; m.y += k * .25; return m; };
    const put = (m, a, b) => { m.position.copy(a).add(b).multiplyScalar(.5); const d = b.clone().sub(a), l = d.length(); m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.divideScalar(l || 1)); m.scale.set(1, l / 1.02, 1); };
    const k1 = kn(hip, f1, -.75), k2 = kn(hip, f2, -.75); put(L.t1, hip, k1); put(L.s1, k1, f1); put(L.t2, hip, k2); put(L.s2, k2, f2);
    const ch = V3(hip.x - lean * .3 - .1 - c * .16, hip.y + .78 - c * .1, hip.z + .22 + c * .32); this.torso.position.copy(hip).lerp(ch, .58); this.torso.quaternion.setFromUnitVectors(V3(0, 1, 0), ch.clone().sub(hip).normalize());
    this.head.position.set(ch.x - lean * .08, ch.y + .5, ch.z + .14); this.head.rotation.set(c * .15, lean * -.35, lean * .15);
    const w = Math.sin(t * 7) * .05, up = air ? .55 : 0, s1 = V3(ch.x, ch.y + .16, ch.z + .3), s2 = V3(ch.x, ch.y + .16, ch.z - .3);
    const h1 = V3(ch.x - lean * .9 - .1, ch.y + .1 + up - c * .55 + lean * .3 + w, ch.z + 1.16 - c * .1), h2 = V3(ch.x + .35 - lean * .7, ch.y + .3 + up + c * .35 - lean * .3 - w, ch.z - 1.14 + c * .2);
    const e1 = s1.clone().lerp(h1, .5); e1.y -= .14; const e2 = s2.clone().lerp(h2, .5); e2.y -= .1; put(L.a1, s1, e1); put(L.f1, e1, h1); put(L.a2, s2, e2); put(L.f2, e2, h2); this.neck = ch;
  }

  /* ---------- particles, chunks, lightning ---------- */
  initFx() {
    const T = THREE, inst = (g, cap, names) => { const ig = new T.InstancedBufferGeometry(); if (g.index) ig.setIndex(g.index); for (const k in g.attributes) ig.setAttribute(k, g.attributes[k]); const o = { ig, cap, i: 0, d: {}, lo: 1e9, hi: -1 }; for (const [k, s] of names) { const a = new T.InstancedBufferAttribute(new Float32Array(cap * s), s); a.setUsage(T.DynamicDrawUsage); ig.setAttribute(k, a); o.d[k] = a; } for (let i = 0; i < cap; i++) o.d.iP.array[i * 4 + 3] = -999; ig.instanceCount = cap; return o; };
    /* chunks */
    this.ck = inst(this.geo([[new T.BoxGeometry(1, 1, 1), {}], [new T.OctahedronGeometry(.6), { x: .3, y: .3 }]]), this.low ? 700 : 1300, [['iP', 4], ['iV', 4], ['iC', 4], ['iG', 2]]);
    const cm = new T.Mesh(this.ck.ig, this.mat({
      v: `attribute vec4 iP,iV,iC; attribute vec2 iG; varying vec3 vN,vB; varying vec4 vC; void main(){ float a=uTime-iP.w, L=iG.y; if(a<0.||a>L){ gl_Position=vec4(2.,2.,2.,1.); return; }
 vec3 p=iP.xyz+iV.xyz*a; p.y-=62.*a*a; float g=iG.x+iV.w*.3; if(p.y<g) p.y=g; /* shrink as they pass the camera, so debris never hides the way ahead */
 float s=iV.w*smoothstep(L,L*.6,a)*mix(.12,1.,smoothstep(16.,85.,length(p-cameraPosition))); float q=h11(iP.x+iP.z)*6.28, r=a*(3.+7.*h11(iP.z)); vec3 ax=normalize(vec3(cos(q),.4,sin(q))); vec3 v=position*s, n=normal; float c=cos(r),k=sin(r); v=v*c+cross(ax,v)*k+ax*dot(ax,v)*(1.-c); n=n*c+cross(ax,n)*k+ax*dot(ax,n)*(1.-c);
 vB=bend(p+v); vN=n; vC=iC; gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`,
      f: `varying vec3 vN,vB; varying vec4 vC; void main(){ vec3 n=normalize(vN),V=normalize(cameraPosition-vB); vec3 c=vC.rgb*(${SUNL}*max(dot(n,uSun),0.)*2.5+.42)+skyCol(reflect(-V,n))*.12+vC.rgb*vC.w; gl_FragColor=vec4(fog(c,vB),1.); }` })); cm.frustumCulled = false; this.scene.add(cm);
    /* soft particles; iC.w: 0 = smoke, 1 = light */
    this.pt = inst(new T.PlaneGeometry(1, 1), this.low ? 1300 : 2600, [['iP', 4], ['iV', 4], ['iC', 4], ['iG', 4]]);
    const pm = new T.Mesh(this.pt.ig, this.mat({
      p: { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation },
      v: `attribute vec4 iP,iV,iC,iG; varying vec2 vU; varying vec4 vC; varying float vK,vS; varying vec3 vB; void main(){ float a=uTime-iP.w, L=iV.w; if(a<0.||a>L){ gl_Position=vec4(2.,2.,2.,1.); return; }
 float k=a/L, dr=iG.w, e=(1.-exp(-dr*a))/dr; vec3 p=iP.xyz+iV.xyz*e; p.y-=.5*iG.z*a*a; p=bend(p); vB=p; float s=mix(iG.x,iG.y,sqrt(k)); vec4 v=viewMatrix*vec4(p,1.); float r=iP.x*3.+a*.8; vec2 q=position.xy; vU=q*2.; float c=cos(r),n=sin(r); q=mat2(c,-n,n,c)*q; v.xy+=q*s; float nf=smoothstep(3.,16.,-v.z); vK=nf*(1.-k)*min(a*18.,1.); vC=iC; vS=h11(iP.x+iP.z); gl_Position=projectionMatrix*v; }`,
      f: `uniform sampler2D uNZ; varying vec2 vU; varying vec4 vC; varying float vK,vS; varying vec3 vB; void main(){ float r=dot(vU,vU); if(r>1.) discard; float n=texture2D(uNZ,vU*.16+vS).r; float sm=smoothstep(1.,.1,r+(n-.5)*1.5), li=pow(max(1.-r,0.),2.2); float a=mix(sm*.55,li,vC.w)*vK; vec3 c=vC.rgb; if(vC.w<.5) c=fog(c*(.7+n*.7),vB); gl_FragColor=vec4(c*a,a*(1.-vC.w)); }` })); pm.frustumCulled = false; pm.renderOrder = 7; this.scene.add(pm);
    /* shock rings on the ground */
    const rg = new T.RingGeometry(.8, 1, 64, 1); this.rings = [];
    for (let i = 0; i < 6; i++) { const m = new T.Mesh(rg, this.mat({ u: { uK: { value: new T.Vector4(0, 0, 0, 0) }, uC: { value: V3(1, 1, 1) }, uA: { value: 0 } }, p: { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }, v: `uniform vec4 uK; varying float vR; varying vec3 vB; void main(){ vR=(length(position.xy)-.8)*5.; vec2 w=uK.xy+position.xy*uK.z; vec3 p=vec3(w.x,hAt(w)+uK.w,w.y); vB=bend(p); gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`, f: `uniform vec3 uC; uniform float uA; varying float vR; varying vec3 vB; void main(){ gl_FragColor=vec4(uC*vR*vR*uA*(1.-smoothstep(.9,1.,vR)),1.); }` })); m.visible = false; m.frustumCulled = false; m.renderOrder = 6; this.scene.add(m); this.rings.push({ m, t: 1, T: 1, R: 1 }); }
    /* lightning */
    const nb = this.nb = 9, sg = this.sg = 9, bp = new T.BufferAttribute(new Float32Array(nb * sg * 6), 3), ba = new T.BufferAttribute(new Float32Array(nb * sg * 2), 1), id = []; bp.setUsage(T.DynamicDrawUsage); ba.setUsage(T.DynamicDrawUsage);
    for (let b = 0; b < nb; b++) for (let i = 0; i < sg - 1; i++) { const q = (b * sg + i) * 2; id.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    const bg = new T.BufferGeometry(); bg.setAttribute('position', bp); bg.setAttribute('aA', ba); bg.setIndex(id);
    this.bolt = { p: bp, a: ba, l: new Float32Array(nb), i: 0 }; const bm = new T.Mesh(bg, this.mat({ p: { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }, v: `attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(bend(position),1.); }`, f: `varying float vA; void main(){ gl_FragColor=vec4(${gl3('#a8d8ff')}*vA*7.,1.); }` })); bm.frustumCulled = false; bm.renderOrder = 8; this.scene.add(bm);
  }
  mark(o, i) { if (i < o.lo) o.lo = i; if (i > o.hi) o.hi = i; }
  push(o) { if (o.hi < 0) return; for (const k in o.d) { const a = o.d[k], s = a.itemSize; a.clearUpdateRanges(); a.addUpdateRange(o.lo * s, (o.hi - o.lo + 1) * s); a.needsUpdate = true; } o.lo = 1e9; o.hi = -1; }
  chunk(x, y, z, vx, vy, vz, s, c, em, gy, life) { const o = this.ck, i = o.i; o.i = (i + 1) % o.cap; o.d.iP.array.set([x, y, z, this.U.uTime.value], i * 4); o.d.iV.array.set([vx, vy, vz, s], i * 4); o.d.iC.array.set([c.x, c.y, c.z, em], i * 4); o.d.iG.array.set([gy, life], i * 2); this.mark(o, i); }
  part(x, y, z, vx, vy, vz, s0, s1, c, k, light, life, grav, drag) { const o = this.pt, i = o.i; o.i = (i + 1) % o.cap; o.d.iP.array.set([x, y, z, this.U.uTime.value], i * 4); o.d.iV.array.set([vx, vy, vz, life], i * 4); o.d.iC.array.set([c.x * k, c.y * k, c.z * k, light], i * 4); o.d.iG.array.set([s0, s1, grav, drag || .8], i * 4); this.mark(o, i); }
  ring(x, z, R, T, c, a, lift) { const r = this.rings.sort((p, q) => q.t / q.T - p.t / p.T)[0]; r.t = 0; r.T = T; r.R = R; r.a = a; r.m.material.uniforms.uK.value.set(x, z, 1, lift || 3); r.m.material.uniforms.uC.value.copy(c); r.m.visible = true; }
  zap(x0, y0, z0, x1, y1, z1, w) {
    const B = this.bolt, b = B.i; B.i = (b + 1) % this.nb; B.l[b] = 1; const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, j = Math.min(12, l * .16);
    for (let i = 0; i < this.sg; i++) { const k = i / (this.sg - 1), e = Math.sin(k * Math.PI), q = (b * this.sg + i) * 6, x = lerp(x0, x1, k) + (Math.random() - .5) * j * e, y = lerp(y0, y1, k) + (Math.random() - .2) * j * e, z = lerp(z0, z1, k) + (Math.random() - .5) * j * e, W = w * (1 - k * .6); B.p.array.set([x - dz / l * W, y - W, z + dx / l * W, x + dz / l * W, y + W, z - dx / l * W], q); }
    B.p.needsUpdate = true;
  }
  smashFx(e, S) {
    const pal = this.pal || (this.pal = [['#177a58', '#39b271', '#8dffd6'], ['#e0527a', '#8dffd6', '#5e8f86'], ['#b2432f', '#fff4e2', '#ffcf9a'], ['#5c6e78', '#4a5a66', '#6e9c74'], ['#ff7ad0', '#54e0ff', '#8f7bff'], ['#a06bff', '#54e0ff', '#ff6fd0'], ['#3a3036', '#6d5a5c', '#ff5a1c'], ['#2c2025', '#ff7a24', '#ffd36a'], ['#2a3f5c', '#54dcff', '#ffb765'], ['#263a58', '#ff7ac2', '#54dcff'], ['#bfeaff', '#8fd8fb', '#ffffff'], ['#d5f3ff', '#9adcf8', '#ffffff'], ['#1a1218', '#0a070b', '#ff1f3c']].map(a => a.map(h => V3(...lin(h)))));
    this.hide(e.x, e.z); const P = pal[e.T], R = Math.random, tall = e.h > 45, n = Math.round((tall ? 9 : 5) * (this.low ? .7 : 1)), v = S.v * .75 + 20, em = [0, 0, .1, .1, .7, .7, 0, .2, .1, .1, .15, .15, 0][e.T];
    for (let i = 0; i < n; i++) { const k = R(), h = k * e.h * .9, s = (tall ? e.w * (.2 + R() * .32) : e.w * (.14 + R() * .24)), q = R() * 6.28, g = (i % 3 === 2) ? 2 : i % 3; this.chunk(e.x + Math.cos(q) * e.w * .3, e.y + h, e.z + Math.sin(q) * e.w * .3, S.fx * v * (.6 + R() * .7) + Math.cos(q) * (18 + 30 * R()), 26 + R() * 62, S.fz * v * (.6 + R() * .7) + Math.sin(q) * (18 + 30 * R()), Math.min(s, 5.5), P[g], g === 2 ? Math.max(em, .8) : em, e.y, 1.1 + R() * .7); }
    const c = this.dust[e.el]; for (let i = 0; i < (tall ? 3 : 1); i++) this.part(e.x, e.y + e.h * (.2 + .5 * R()), e.z, S.fx * v * .5 + (R() - .5) * 30, 16 + R() * 22, S.fz * v * .5 + (R() - .5) * 30, e.w * .5 + 4, e.w * 1.2 + 22, c, 1, 0, .8 + R() * .5, -8, 1.4);
    for (let i = 0; i < 2; i++) this.part(e.x, e.y + e.h * R(), e.z, S.fx * v + (R() - .5) * 90, 30 + R() * 70, S.fz * v + (R() - .5) * 90, 3, .6, ECOL[e.el], 2.6, 1, .6 + R() * .5, 70, .8);
    if ((S.el === 4 || S.reach > 0) && R() < .35) { const sd = Math.sign((e.x - S.x) * S.rx + (e.z - S.z) * S.rz) || 1, o = sd * 42; this.zap(S.x + S.rx * o - S.fx * 6, S.y + S.H * 1.25, S.z + S.rz * o - S.fz * 6, e.x, e.y + e.h * .7, e.z, .38); }
  }

  /* ---------- the fall ---------- */
  initFall() {
    const T = THREE; this.dust = ['#2f6a4c', '#bfeef0', '#d98fa8', '#4a3a3c', '#46608a', '#e8f7ff'].map(h => V3(...lin(h)));
    const g = new T.IcosahedronGeometry(1, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .15 * Math.sin(x * 4 + 1) * Math.cos(z * 5) + .09 * Math.sin(y * 9 + x * 6); p.setXYZ(i, x * k, y * k, z * k); }
    this.meteor = new T.Mesh(this.geo([[g, { c: '#54403f' }]]), this.mat({ v: `varying vec3 vN,vB,vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vB=bend(w.xyz); vN=normalize(mat3(modelMatrix)*normal); vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(vB,1.); }`, f: `uniform sampler2D uNZ; uniform vec3 uDir; uniform float uHeat; varying vec3 vN,vB,vP; void main(){ vec3 n=normalize(vN); float g=texture2D(uNZ,vP.xy*.3+vP.z*.2).g, r=texture2D(uNZ,vP.zy*.4).r; float fw=smoothstep(-.35,.8,dot(n,uDir)); vec3 c=mix(${gl3('#2a1c1e')},${gl3('#7a5a52')},r)*(.35+max(dot(n,uSun),0.)*1.8); c+=mix(${gl3('#ff3000')},${gl3('#ffe08a')},fw)*(smoothstep(.2,.0,g)*1.6+fw*fw*1.8)*(.3+uHeat); gl_FragColor=vec4(c,1.); }`, u: { uDir: { value: V3(0, -1, 0) }, uHeat: { value: 0 } } }));
    this.scene.add(this.meteor);
    /* fire streaming back over the meteor */
    const cg = new T.CylinderGeometry(1, .5, 1, 36, 18, true).translate(0, .5, 0);
    this.fire = new T.Mesh(cg, this.mat({ u: { uHeat: { value: 0 } }, p: { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide },
      v: `uniform sampler2D uNZ; varying vec2 vU; varying float vF; void main(){ float t=position.y, a=atan(position.x,position.z); vU=vec2(a/6.2832*2.,t); float n=textureLod(uNZ,vec2(a/6.2832*2.,t*.5-uTime*1.7),0.).r; float r=(sqrt(t*1.6)*.95+.02)*(1.-t*.35)*(1.+(n-.5)*1.3*t); vec3 p=vec3(sin(a)*r,t,cos(a)*r); vec4 w=modelMatrix*vec4(p,1.); vec3 b=bend(w.xyz); vec3 N=normalize(mat3(modelMatrix)*vec3(sin(a),-.3,cos(a))); vF=abs(dot(N,normalize(cameraPosition-b))); gl_Position=projectionMatrix*viewMatrix*vec4(b,1.); }`,
      f: `uniform sampler2D uNZ; uniform float uHeat; varying vec2 vU; varying float vF; void main(){ float n=texture2D(uNZ,vec2(vU.x,vU.y*.7-uTime*2.1)).a, m=texture2D(uNZ,vec2(vU.x*2.,vU.y*1.6-uTime*3.4)).r; float a=smoothstep(.25,.85,n*.7+m*.5)*(1.-vU.y)*smoothstep(0.,.05,vU.y)*(1.2-vF*.6); vec3 c=mix(${gl3('#ff2d00')},${gl3('#ffd98a')},clamp((1.-vU.y)*1.1*a+.1,0.,1.)); c=mix(c,${gl3('#7fd8ff')},uHeat*.35*(1.-vU.y)); gl_FragColor=vec4(c*a*(.55+uHeat*1.1)*smoothstep(1.,.35,vU.y),1.); }` }));
    this.fire.renderOrder = 6; this.fire.frustumCulled = false; this.scene.add(this.fire);
    /* aurora gates */
    this.gm = []; const tg = new T.TorusGeometry(42, 1.9, 8, 56), dg = new T.CircleGeometry(41, 40);
    for (let i = 0; i < 7; i++) {
      const u = { uC: { value: V3(...lin('#3dffc0')) }, uA: { value: 1 } }, add = { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide };
      const a = new T.Mesh(tg, this.mat({ u, p: add, v: `varying vec3 vP; void main(){ vP=position; vec4 w=modelMatrix*vec4(position,1.); gl_Position=projectionMatrix*viewMatrix*vec4(bend(w.xyz),1.); }`, f: `uniform vec3 uC; uniform float uA; varying vec3 vP; void main(){ float a=atan(vP.y,vP.x); gl_FragColor=vec4((uC*1.7+.12)*uA*(.75+.4*sin(a*6.+uTime*6.)),1.); }` }));
      const d = new T.Mesh(dg, this.mat({ u, p: add, v: `varying vec3 vP; void main(){ vP=position; vec4 w=modelMatrix*vec4(position,1.); gl_Position=projectionMatrix*viewMatrix*vec4(bend(w.xyz),1.); }`, f: `uniform sampler2D uNZ; uniform vec3 uC; uniform float uA; varying vec3 vP; void main(){ float r=length(vP.xy)/41.; float n=texture2D(uNZ,vec2(vP.x*.012,vP.y*.002+uTime*.05)).a; gl_FragColor=vec4(uC*uA*(n*n*.34*smoothstep(1.,.2,r)+pow(r,6.)*.4),1.); }` }));
      const G = new T.Group(); G.add(a, d); a.renderOrder = d.renderOrder = 5; a.frustumCulled = d.frustumCulled = false; this.scene.add(G); this.gm.push({ G, u, k: 0 });
    }
    /* thunderheads */
    const nC = this.nC = this.low ? 70 : 130, cb = new T.InstancedBufferGeometry(), pl = new T.PlaneGeometry(1, 1); cb.setIndex(pl.index); cb.setAttribute('position', pl.attributes.position); this.clA = new T.InstancedBufferAttribute(new Float32Array(nC * 4), 4); cb.setAttribute('iA', this.clA); cb.instanceCount = nC;
    this.clouds = new T.Mesh(cb, this.mat({ p: { transparent: true, depthWrite: false },
      v: `attribute vec4 iA; varying vec2 vU; varying float vN,vS; varying vec3 vB; void main(){ vec3 p=bend(iA.xyz); vB=p; vec4 v=viewMatrix*vec4(p,1.); vU=position.xy*2.; v.xy+=position.xy*iA.w*vec2(1.25,.95); vN=smoothstep(20.,190.,-v.z)*smoothstep(4200.,2600.,-v.z); vS=h11(iA.x); gl_Position=projectionMatrix*v; }`,
      f: `uniform sampler2D uNZ; varying vec2 vU; varying float vN,vS; varying vec3 vB; void main(){ float r=dot(vU,vU); if(r>1.) discard; float n=texture2D(uNZ,vU*.16+vS*7.+uTime*.004).r*.7+texture2D(uNZ,vU*.42+vS*3.).a*.3; float a=smoothstep(.32,.72,n*(1.25-r)+.1)*smoothstep(1.,.5,r)*vN; vec3 c=mix(${gl3('#5c8aa3')},${gl3('#ffe0c0')},clamp(vU.y*.45+.5+(n-.5),0.,1.)); gl_FragColor=vec4(c*1.02,a*.62); }` }));
    this.clouds.frustumCulled = false; this.clouds.renderOrder = 4; this.scene.add(this.clouds);
  }
  startRun(S) {
    const px = S.fx * 2300, py = -2600, pz = S.fz * 2300, l = Math.hypot(px, py, pz); this.pd = V3(px / l, py / l, pz / l);
    const gy = this.w.sm(S.bx, S.bz);
    S.gates.forEach((g, i) => { const m = this.gm[i], k = 1 - g.u; m.k = 0; m.G.visible = true; m.G.scale.setScalar(1); m.u.uA.value = 1; m.u.uC.value.set(...lin('#3dffc0')); m.G.position.set(S.bx - S.fx * 2300 * k + S.rx * g.o, lerp(gy, 2600, k), S.bz - S.fz * 2300 * k + S.rz * g.o); m.G.lookAt(m.G.position.clone().add(this.pd)); });
    const A = this.clA.array, r = rng(S.t * 1000 + S.bx); for (let i = 0; i < this.nC; i++) { const y = 560 + r() * 420, k = (y - gy) / 2600, a = (r() - .5), b = r() - .5; A.set([S.bx - S.fx * 2300 * k + S.rx * a * 2600 + S.fx * b * 2200, y, S.bz - S.fz * 2300 * k + S.rz * a * 2600 + S.fz * b * 2200, 240 + r() * 420], i * 4); } this.clA.needsUpdate = true;
    this.lastCell = null; this.resetTr = true; this.camYaw = S.yaw; this.U.uHot.value = 1; this.U.uRing.value.w = 0; this.fov = 74; this.roll = 0; this.impT = -1; this.fillObjects(S.bx, S.bz, S.fx, S.fz, true); this.snap = true;
  }

  /* ---------- title globe ---------- */
  initGlobe() {
    const T = THREE, G = this.globe = new T.Group(); this.gscene.add(G);
    const gv = `varying vec3 vN,vW; varying vec3 vO; void main(){ vO=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
    this.gsun = V3(.62, -.36, .52).normalize();
    this.ball = new T.Mesh(new T.SphereGeometry(10, 96, 64), this.mat({ u: { uGS: { value: this.gsun } }, v: gv, f: `uniform sampler2D uNT,uST,uWA,uWB,uNZ; uniform vec3 uGS; varying vec3 vN,vW,vO;
void main(){ vec3 o=normalize(vO), n=normalize(vN), V=normalize(cameraPosition-vW); vec2 uv=vec2(atan(o.z,o.x)/6.28318+.5,asin(clamp(o.y,-1.,1.))/2.5133+.5);
 vec2 wv=(textureLod(uNZ,uv*vec2(20.,10.),0.).ra-.5)*.012; vec4 A=textureLod(uWA,uv+wv,1.),B=textureLod(uWB,uv+wv,1.),q=textureLod(uNT,uv,0.)*step(abs(uv.y-.5),.5)+vec4(.5,.5,1.,0.)*step(.5,abs(uv.y-.5)),t=textureLod(uNZ,uv*vec2(14.,7.),0.),t2=textureLod(uNZ,uv*vec2(18.,9.),1.2); float el=textureLod(uST,uv,0.).y;
 vec3 g=q.xyz*2.-1.; vec3 e=normalize(cross(vec3(0.,1.,0.),n)); n=normalize(n+(e*g.x+cross(n,e)*g.y)*.9); float nl=dot(n,uGS), d=max(nl,0.), nt=smoothstep(.12,-.2,dot(normalize(vN),uGS));
 vec3 c=A.x*mix(${gl3('#0d4a3c')},${gl3('#3f9e58')},t.r)+A.y*mix(${gl3('#03405a')},${gl3('#0c8b9c')},t.r)+A.z*mix(${gl3('#a14e63')},${gl3('#f0a488')},t.r)+A.w*mix(${gl3('#170f12')},${gl3('#4a3436')},t.r)+B.x*mix(${gl3('#0a1626')},${gl3('#1b3350')},t.r)+B.y*mix(${gl3('#a8d8ee')},${gl3('#ffffff')},t.r);
 vec3 em=A.w*mix(${gl3('#ff3b08')},${gl3('#ffb03a')},t2.r)*smoothstep(.20,.0,t2.g)*2.6+B.x*mix(${gl3('#27e7ff')},${gl3('#ff4fa8')},step(.5,t.r))*(smoothstep(.25,.0,abs(fract(uv.x*170.)-.5)-.28)*.0+smoothstep(.10,.0,min(abs(fract(uv.x*128.)-.5),abs(fract(uv.y*128.)-.5)))*1.1+smoothstep(.62,.72,t2.b)*.7)+A.x*${gl3('#4dffb0')}*nt*smoothstep(.6,.9,t2.a)*.3+A.z*${gl3('#ff6fd0')}*smoothstep(.95,1.,t2.b)*.8;
 float sp=A.y*pow(max(dot(reflect(-uGS,n),V),0.),26.)*1.3;
 c=c*(${SUNL}*d*1.9+${gl3('#3f8fb8')}*.07)+sp*${SUNL}*.8+em*(.45+nt*1.1);
 float D=q.w; vec3 hue=uEC[int(clamp(el*6.,0.,5.))]; float pl=.75+.45*sin(uTime*2.2+uv.x*60.); c=mix(c,hue*.12,smoothstep(.1,.5,D)); c+=(hue*2.4+.5)*smoothstep(.12,.6,D)*pl;
 vec2 cu=uv*vec2(5.,3.)+vec2(uTime*.0025,0.); float cl=textureLod(uNZ,cu,0.).r*.62+textureLod(uNZ,cu*2.9,0.).a*.38; float pole=smoothstep(.915,.955,abs(o.y)+.03*(t.r-.5)); cl=max(smoothstep(.54,.80,cl)*.62,pole*(.8+.2*t2.r)); c=mix(c,vec3(1.,.95,.9)*(max(dot(normalize(vN),uGS),0.)*1.25+.015),cl*(1.-smoothstep(.1,.5,D)*.85));
 float f=pow(1.-max(dot(normalize(vN),V),0.),3.); c+=mix(${gl3('#2f9fd8')},${gl3('#ffb06a')},smoothstep(.0,.8,1.-abs(dot(normalize(vN),uGS))))*f*(.12+max(dot(normalize(vN),uGS)+.25,0.)*1.5); gl_FragColor=vec4(c,1.); }` })); G.add(this.ball);
    const at = new T.Mesh(new T.SphereGeometry(10.9, 64, 48), this.mat({ u: { uGS: { value: this.gsun } }, p: { side: T.BackSide, transparent: true, blending: T.AdditiveBlending, depthWrite: false }, v: gv, f: `uniform vec3 uGS; varying vec3 vN,vW,vO; void main(){ vec3 V=normalize(cameraPosition-vW), n=normalize(vN); float f=pow(max(dot(-V,n)*1.0,0.),3.2); float s=dot(n,uGS)*.5+.5; gl_FragColor=vec4(mix(${gl3('#2fa8e6')},${gl3('#ffc78a')},pow(s,3.))*f*2.4*smoothstep(.2,.95,s),1.); }` })); this.gscene.add(at); this.atm = at;
    const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.space = new T.Mesh(sg, this.mat({ u: { uInv: { value: new T.Matrix4() }, uGS: { value: this.gsun } }, p: { depthTest: false, depthWrite: false }, v: `uniform mat4 uInv; varying vec3 vD; void main(){ vec4 a=uInv*vec4(position.xy,1.,1.); vD=a.xyz/a.w; gl_Position=vec4(position.xy,1.,1.); }`,
      f: `uniform sampler2D uNZ; uniform vec3 uGS; varying vec3 vD; void main(){ vec3 d=normalize(vD); vec2 u=vec2(atan(d.z,d.x)/6.283,d.y*.5); float a=textureLod(uNZ,u*vec2(2.,1.4)+.1,0.).r,b=textureLod(uNZ,u*vec2(5.,3.),0.).a; float band=exp(-sq(d.y*1.6+d.x*.6+.25+(a-.5)*.7)*3.); vec3 c=${gl3('#020b14')}+${gl3('#0b4a5e')}*band*sq(a)*(.3+b)*1.1+${gl3('#c0432c')}*band*smoothstep(.36,.8,b*a*1.5)*.30;
 for(int k=0;k<2;k++){ vec3 q=d*(k==0?120.:230.),id=floor(q); float h=fract(sin(dot(id,vec3(12.9,78.2,37.7)))*43758.5); c+=mix(vec3(1.,.8,.6),vec3(.7,.9,1.),fract(h*91.))*smoothstep(k==0?.22:.34,.0,length(fract(q)-.5))*step(.986-band*.008,h)*(k==0?2.6:1.1)*(.7+.3*sin(uTime*2.+h*700.)); }
 c+=${gl3('#ffcf9a')}*pow(max(dot(d,uGS),0.),40.)*.6; gl_FragColor=vec4(c,1.); }` })); this.space.frustumCulled = false; this.space.renderOrder = -5; this.gscene.add(this.space);
    /* a small comet circling the planet */
    this.comet = new T.Mesh(new T.IcosahedronGeometry(.16, 0), new T.MeshBasicMaterial({ color: new T.Color(6, 3, 1.4) })); this.gscene.add(this.comet);
    const n = 60, cg = new T.BufferGeometry(); this.cp = new T.BufferAttribute(new Float32Array(n * 6), 3); const ca = []; const id = []; for (let i = 0; i < n; i++) { ca.push(1 - i / (n - 1), 1 - i / (n - 1)); if (i < n - 1) { const q = i * 2; id.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } } cg.setAttribute('position', this.cp); cg.setAttribute('aA', new T.Float32BufferAttribute(ca, 1)); cg.setIndex(id);
    this.ctail = new T.Mesh(cg, this.mat({ p: { transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }, v: `attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, f: `varying float vA; void main(){ gl_FragColor=vec4(mix(${gl3('#ff3a10')},${gl3('#ffd890')},vA)*vA*vA*2.6,1.); }` })); this.ctail.frustumCulled = false; this.gscene.add(this.ctail);
    this.gz = 0; this.gspin = .4;
  }
  cometAt(a) { const r = 13.2; return V3(Math.cos(a) * r, Math.sin(a * 1) * r * .34, Math.sin(a) * r).applyAxisAngle(V3(0, 0, 1), .42); }
  globePoint(x, z) { // world position -> screen, or null when hidden behind the planet
    const lon = ((((x / WORLD) % 1) + 1) % 1 - .5) * Math.PI * 2, lat = ((((z / WORLD) % 1) + 1) % 1 - .5) * 2.5133, p = V3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).multiplyScalar(10).applyMatrix4(this.globe.matrixWorld);
    const f = p.clone().normalize().dot(this.gcam.position.clone().sub(p).normalize()); p.project(this.gcam); return { x: (p.x * .5 + .5) * this.W, y: (-p.y * .5 + .5) * this.Hh, v: f };
  }
  title(dt, zoom) {
    const U = this.U, a = this.W / this.Hh; U.uTime.value += dt; this.gspin += dt * .035; this.globe.rotation.set(.32, this.gspin, 0);
    const wide = a > 1.05, d = wide ? 40 : 46 / Math.max(.52, Math.min(1, a * 1.25)), z = zoom * zoom * zoom; const c = this.gcam; c.aspect = a; c.near = .1; c.far = 400; c.fov = lerp(38, 52, z);
    c.position.set(0, 0, lerp(d, 11.4, z)); const off = (wide ? [-.30, .075] : [0, .055]); const k = Math.tan(38 * Math.PI / 360) * d * 2 * (1 - z); c.position.x += off[0] * k * Math.min(a, 1.9) * .82; c.position.y += off[1] * k * -1; c.rotation.set(0, 0, zoom * .25); c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.space.material.uniforms.uInv.value.copy(c.matrixWorld).setPosition(0, 0, 0).multiply(c.projectionMatrixInverse);
    const t = U.uTime.value * .33, P = this.cp.array; this.comet.position.copy(this.cometAt(t)); this.comet.rotation.set(t * 5, t * 3, 0); for (let i = 0; i < 60; i++) { const p = this.cometAt(t - i * .013), w = .17 * (1 - i / 60); P.set([p.x, p.y - w, p.z, p.x, p.y + w, p.z], i * 6); } this.cp.needsUpdate = true;
    this.flush(); this.flash = zoom > .72 ? (zoom - .72) / .28 : Math.max(0, this.flash - dt * 2);
    this.post.uSpeed.value = zoom; this.post.uAb.value = zoom * 1.2; this.draw(this.gscene, c);
  }

  /* ---------- a frame of play ---------- */
  frame(S, dt, view) {
    const U = this.U, w = this.w, fall = S.state === 'fall', W = this.wu; U.uTime.value += dt; U.uP.value.set(S.x, S.y, S.z);
    const alt = fall ? S.alt : 0; U.uR.value = lerp(24000, 5600, sstep(100, 2300, alt)); U.uSpace.value = sstep(700, 2500, alt);
    const tc = this.tints || (this.tints = ['#4fd0a0', '#5fc6e0', '#ff9fb0', '#e8553a', '#8a7bff', '#c4ecff'].map(h => V3(...lin(h)))); this.tint.lerp(tc[w.biome(S.x, S.z)], Math.min(1, dt * .9)); U.uTint.value.copy(this.tint);
    this.flush(); { const ov = S.state === 'over', q = ov ? -1.15 : 1; this.placeTerrain(S.x, S.z, S.fx * q, S.fz * q); U.uDusk.value = ov ? Math.min(1, U.uDusk.value + dt * .55) : Math.max(0, U.uDusk.value - dt * 3); } this.fillObjects(fall ? S.bx : S.x, fall ? S.bz : S.z, S.fx, S.fz, false);
    /* wave */
    const act = S.state === 'impact' || S.state === 'surf' || S.state === 'dying'; this.wave.visible = act && S.H > .4;
    W.uWP.value.set(S.x, 0, S.z); W.uWF.value.set(S.fx, S.fz); W.uWS.value.set(S.H, Math.max(70, S.hw * 2.35), S.over > 0 ? Math.min(1, S.over) : 0, 0); W.uE0.value = S.prevEl; W.uE1.value = S.el; W.uEM.value = S.elMix;
    U.uFront.value.set(S.x + S.fx * 26, S.z + S.fz * 26, S.el, act ? Math.min(1, S.H / 24) : 0);
    if (S.state === 'impact') { const k = S.st / 1.75; U.uRing.value.set(S.bx, S.bz, 210 * (1 - Math.pow(1 - k, 2.2)), (1 - k) * (S.blast / 100 + .3)); } else U.uRing.value.w = 0;
    /* rider */
    const R = this.rider, ry = S.y + (fall ? 0 : S.H * .55 + .6), ec = ECOL[S.el]; this.pose(S, dt); R.visible = S.state !== 'over' || true;
    const pitch = fall ? .62 : S.grounded ? -Math.atan(S.slope) * .9 : -Math.atan2(S.vy, Math.max(80, S.v)) * .55;
    this.pit = this.pit === undefined ? pitch : lerp(this.pit, pitch, Math.min(1, dt * 9)); this.bank = lerp(this.bank || 0, S.steer * (fall ? .45 : .62), Math.min(1, dt * 9));
    R.position.set(S.x, ry, S.z); R.rotation.set(0, 0, 0); R.rotateY(S.yaw + (S.spin || 0)); R.rotateX(this.pit); R.rotateZ(this.bank);
    this.rmat.uniforms.uGl.value.copy(fall ? V3(1, .42, .12) : this.trailCol || ec); R.updateMatrixWorld(true);
    /* meteor */
    this.meteor.visible = this.fire.visible = this.clouds.visible = fall; const hot = fall ? sstep(2550, 1500, alt) * .55 + S.hot * .7 : 0;
    if (fall) {
      const pd = this.pd, m = this.meteor, q = this.fire; m.position.set(S.x + pd.x * 2 , S.y - 8.6, S.z + pd.z * 2); m.scale.setScalar(8.6); m.rotation.set(S.t * .25, S.yaw, 0); m.material.uniforms.uDir.value.copy(pd); m.material.uniforms.uHeat.value = hot;
      q.position.copy(m.position).addScaledVector(pd, 11.5); q.quaternion.setFromUnitVectors(V3(0, 1, 0), pd.clone().negate()); q.scale.set(17, 74 + hot * 46, 17); q.material.uniforms.uHeat.value = hot;
      S.gates.forEach((g, i) => { const m = this.gm[i]; if (g.hit === 1) { m.k = Math.min(1, m.k + dt * 2.2); m.G.scale.setScalar(1 + m.k * 1.5); m.u.uA.value = (1 - m.k) * 3; m.u.uC.value.set(1, .95, .7); } else if (g.hit === 2) { m.u.uC.value.set(.8, .1, .1); m.u.uA.value = .35; } m.G.visible = g.hit !== 1 || m.k < 1; });
    } else for (const m of this.gm) m.G.visible = false;
    /* trails */
    const cr = Math.cos(S.yaw + S.spin), sr = Math.sin(S.yaw + S.spin), rs = this.resetTr; this.resetTr = false; if (dt > 0) {
      const tc2 = this.trailCol || ec; this.tr.forEach((t, i) => { const o = i ? 1 : -1, p = V3(o * .5, 0, -1.7).applyMatrix4(R.matrixWorld); t.m.material.uniforms.uCol.value.copy(tc2); t.m.visible = !fall && S.state !== 'over'; this.ribbon(t, p.x, p.y, p.z, S.rx, S.rz, rs || S.st < .03, false); });
      const nk = this.neck.clone().applyMatrix4(R.matrixWorld), F = this.scarf, tt = U.uTime.value; F.m.visible = true; const P = F.pts, vx = fall ? this.pd : V3(S.fx, 0, S.fz); P.length = 0; for (let i = 0; i < F.n; i++) { const k = i * .82, wv = Math.sin(tt * 13 - i * .62) * i * .045; P.push([nk.x - vx.x * k + S.rx * (wv + S.steer * -i * .06), nk.y + .25 - vx.y * k + Math.sin(tt * 9 - i * .5) * i * .05 - (fall ? 0 : S.grounded ? 0 : clamp(S.vy, -160, 160) * i * .0022), nk.z - vx.z * k + S.rz * (wv + S.steer * -i * .06), S.rx, S.rz]); } const f0 = P.shift(); this.ribbon(F, f0[0], f0[1], f0[2], f0[3], f0[4], false, true);
    }
    if (act && dt > 0) this.sprayFx(S, dt);
    for (const r of this.rings) if (r.m.visible) { r.t += dt; const k = r.t / r.T; if (k >= 1) { r.m.visible = false; continue; } r.m.material.uniforms.uK.value.z = r.R * (1 - Math.pow(1 - k, 2.4)); r.m.material.uniforms.uA.value = r.a * (1 - k) * (1 - k); }
    { const B = this.bolt; let on = false; for (let b = 0; b < this.nb; b++) { B.l[b] = Math.max(0, B.l[b] - dt * 6); if (B.l[b] > 0) on = true; const v = B.l[b] * (Math.random() < .3 ? .4 : 1); for (let i = 0; i < this.sg * 2; i++) B.a.array[b * this.sg * 2 + i] = v; } if (on || this.bon) B.a.needsUpdate = true; this.bon = on; }
    this.push(this.ck); this.push(this.pt);
    this.camera(S, dt, view); this.shake = Math.max(0, this.shake - dt * 1.6); this.flash = Math.max(0, this.flash - dt * 1.35);
    const sp = act || fall ? clamp((S.v - 130) / 190, 0, 1) : 0, po = this.post; po.uSpeed.value += ((fall ? .35 + S.hot * .5 : sp) - po.uSpeed.value) * Math.min(1, dt * 5 + .001); po.uAb.value = po.uSpeed.value * .55 + this.shake * 1.4 + (S.over > 0 ? .35 : 0);
    this.sky.material.uniforms.uInv.value.copy(this.cam.matrixWorld).setPosition(0, 0, 0).multiply(this.cam.projectionMatrixInverse);
    this.draw(this.scene, this.cam);
  }
  sprayFx(S, dt) {
    this.spray += dt * (this.low ? 70 : 130) * (S.H / 30) * (S.state === 'dying' ? .5 : 1); const W = this.wu.uWS.value.y, R = Math.random, c = ECOL[S.el], du = this.dust[S.el], w = this.w;
    while (this.spray > 1) {
      this.spray--; const s = (R() < .5 ? -1 : 1) * (.06 + R() * .62), as = Math.abs(s), H = S.H * (.55 + .92 * sstep(.15, .66, as * W / 112)) * (1 - sstep(.62, 1, as)), f = H * .25 * sstep(.16, .7, as * W / 112) - Math.pow(as, 1.6) * W * .5, x = S.x + S.fx * f + S.rx * s * W, z = S.z + S.fz * f + S.rz * s * W, y = w.h(x, z) + H * (.9 + R() * .15), k = S.v * (.55 + R() * .5);
      if (R() < .42) this.part(x, y, z, S.fx * k + S.rx * s * 40, 14 + R() * 34, S.fz * k + S.rz * s * 40, 5 + R() * 5, 22 + R() * 20, du, 1.0, 0, .7 + R() * .6, 14, 1.1);
      else this.part(x, y, z, S.fx * k * 1.1 + (R() - .5) * 46, 24 + R() * 60, S.fz * k * 1.1 + (R() - .5) * 46, 1.4 + R() * 2, .3, c, 2.4, 1, .6 + R() * .6, 88, .7);
    }
    if (R() < dt * 22) { const x = S.x - S.fx * 50 + (R() - .5) * 60, z = S.z - S.fz * 50 + (R() - .5) * 60; this.part(x, w.h(x, z) + 3, z, S.fx * 20, 18, S.fz * 20, 12, 46, du, .8, 0, 1.5, -5, 1); }
    if ((S.el === 4 || S.reach > 0) && R() < dt * 16) { const s = (R() < .5 ? -1 : 1) * (.2 + R() * .4), x = S.x + S.rx * s * W + S.fx * 20, z = S.z + S.rz * s * W + S.fz * 20; const o = Math.sign(s) * (46 + R() * 20); this.zap(S.x + S.rx * o, S.y + S.H * 1.35, S.z + S.rz * o, x + S.fx * 90 * R() + S.rx * o * .5, w.h(x, z) + 6, z + S.fz * 90 * R() + S.rz * o * .5, .34); }
    if (S.inScar > .4) for (let i = 0; i < 2; i++) this.part(S.x + S.fx * 60 + (R() - .5) * 50, S.y + R() * 30, S.z + S.fz * 60 + (R() - .5) * 50, -S.fx * 40, 4, -S.fz * 40, 2.4, .4, c, 3, 1, .5, 0, .5);
  }
  camera(S, dt, view) {
    const c = this.cam, a = this.W / this.Hh, w = this.w, port = a < 1 ? 1 : 0, P = V3(0, 0, 0), L = V3(0, 0, 0); let fov = 70, k = Math.min(1, dt * 9);
    if (S.state === 'fall') {
      const p = this.pd, u = V3(0, 1, 0).addScaledVector(p, p.y * -1).normalize(), b = 46 + port * 14 - S.hot * 6; const inb = sstep(0, .9, S.t); P.set(S.x, S.y, S.z).addScaledVector(p, -b).addScaledVector(u, 19 + port * 4); P.x -= S.rx * S.offV * .035; P.z -= S.rz * S.offV * .035; L.set(S.x, S.y, S.z).addScaledVector(p, 80).addScaledVector(u, 4 + port * 4); fov = lerp(46, 76 + S.hot * 16, inb); this.camYaw = S.yaw; k = 1;
      this.roll = lerp(this.roll, S.steer * .16, Math.min(1, dt * 4)); this.shake = Math.max(this.shake, .10 + S.hot * .16 + sstep(700, 100, S.alt) * .22);
    } else if (S.state === 'over') {
      /* pull back to admire the scar */
      const t = S.st + 1.9, e = sstep(0, 4.5, t), ang = S.yaw + Math.PI + .5 * Math.sin(t * .1) + .35, d = lerp(40, 330, e), h = lerp(20, 215, e); P.set(S.x - Math.sin(ang) * d, 0, S.z - Math.cos(ang) * d); P.y = S.y + h; L.set(S.x - S.fx * 240 * e, S.y - 30 * e, S.z - S.fz * 240 * e); fov = 62; k = Math.min(1, dt * 1.8); this.roll *= .95;
    } else {
      let dy = S.yaw - this.camYaw; this.camYaw += dy * Math.min(1, dt * 5.2); const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw), air = S.grounded ? 0 : Math.min(1, S.airT * 1.4), sp = clamp((S.v - 110) / 200, 0, 1), ry = S.y + S.H * .55;
      const b = 26 + S.H * .13 + sp * 6 + air * 9 + port * 11, h = 11 + S.H * .13 + air * 3 + port * 5; P.set(S.x - fx * b, ry + h, S.z - fz * b); const g = w.h(P.x, P.z) + S.H * .62 + 5; if (P.y < g) P.y = g;
      const lk = 60; let ly = ry + 5.5 + (S.grounded ? S.slope * 26 : clamp(S.vy, -190, 120) * .12); L.set(S.x + fx * lk, ly - air * 5, S.z + fz * lk); fov = 72 + sp * 17 + (S.over > 0 ? 6 : 0) + port * 8; this.roll = lerp(this.roll, S.steer * .13, Math.min(1, dt * 5)); k = Math.min(1, dt * 16);
      if (S.state === 'impact') { const e = sstep(.35, 1.75, S.st), q = V3(S.bx - S.fx * 150 + S.rx * 130, S.y + 135, S.bz - S.fz * 150 + S.rz * 130); P.lerp(q, 1 - e); L.lerp(V3(S.bx, w.h(S.bx, S.bz) + 10, S.bz), 1 - e); this.camYaw = S.yaw; fov = lerp(80, fov, e); k = 1; }
    }
    if (this.snap) { k = 1; this.snap = false; this.fov = fov; }
    if (S.state !== 'fall' && S.state !== 'impact' && S.state !== 'over') { const lx = S.x - (this.sx ?? S.x), lz = S.z - (this.sz ?? S.z); this.camP.x += lx; this.camP.z += lz; this.camL.x += lx; this.camL.z += lz; }
    this.sx = S.x; this.sz = S.z; this.camP.lerp(P, k); this.camL.lerp(L, k); this.fov += (fov - this.fov) * Math.min(1, dt * 5);
    const s = this.shake * this.shake * this.motion * 5, t = U_time(this) * 31; c.position.copy(this.camP); c.position.x += Math.sin(t * 1.1) * s; c.position.y += Math.sin(t * 1.37 + 2) * s; c.position.z += Math.sin(t * .93 + 4) * s;
    c.up.set(0, 1, 0); c.lookAt(this.camL); c.rotateZ(-this.roll + Math.sin(t * .8) * s * .008); c.aspect = a; c.fov = Math.min(112, this.fov); c.near = S.state === 'fall' ? 2 : 1.2; c.far = S.state === 'fall' ? 12000 : 7500; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
  }

  /* ---------- post: glow, streaks, film ---------- */
  initPost() {
    const T = THREE, g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.qs = new T.Scene(); this.qc = new T.Camera(); this.quad = new T.Mesh(g); this.quad.frustumCulled = false; this.qs.add(this.quad);
    const vs = 'varying vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', m = (u, f, x) => new T.ShaderMaterial(Object.assign({ uniforms: u, vertexShader: vs, fragmentShader: 'varying vec2 vU;' + f, depthTest: false, depthWrite: false }, x || {}));
    this.mDown = m({ t: { value: null }, p: { value: new T.Vector2() }, k: { value: 0 } }, `uniform sampler2D t; uniform vec2 p; uniform float k; vec3 s(float x,float y){ return min(texture2D(t,vU+vec2(x,y)*p).rgb,vec3(30.)); } void main(){ vec3 c=s(0.,0.)*.25+(s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))*.125+(s(-2.,0.)+s(2.,0.)+s(0.,-2.)+s(0.,2.))*.0625; if(k>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.95,2.4,l); } gl_FragColor=vec4(max(c,0.),1.); }`);
    this.mUp = m({ t: { value: null }, p: { value: new T.Vector2() }, k: { value: 1 } }, `uniform sampler2D t; uniform vec2 p; uniform float k; vec3 s(float x,float y){ return texture2D(t,vU+vec2(x,y)*p).rgb; } void main(){ gl_FragColor=vec4((s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.)+2.*(s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))+4.*s(0.,0.))/16.*k,1.); }`, { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor });
    this.post = { t: { value: null }, b: { value: null }, uFlash: { value: 0 }, uSpeed: { value: 0 }, uAb: { value: 0 }, uT: { value: 0 }, uAsp: { value: 1 }, uSat: { value: 1 }, uFade: { value: 1 } };
    this.mFin = m(this.post, `uniform sampler2D t,b; uniform float uFlash,uSpeed,uAb,uT,uAsp,uSat,uFade; float h(float n){ return fract(sin(n)*43758.5453); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 d=vU-.5; float r=length(d*vec2(uAsp,1.)*(uAsp>1.?1./uAsp:1.)*1.); vec2 o=d*(.006*uAb*r*2.2); vec3 c;
 if(uSpeed>.05){ vec2 st=d*uSpeed*.026*smoothstep(.16,.62,r); float jt=h(dot(gl_FragCoord.xy,vec2(12.98,78.23))+fract(uT)*9.); c=vec3(0.); for(int i=0;i<5;i++){ vec2 q=vU-st*(float(i)+jt-.5); c+=vec3(texture2D(t,q+o).r,texture2D(t,q).g,texture2D(t,q-o).b); } c/=5.; } else c=vec3(texture2D(t,vU+o).r,texture2D(t,vU).g,texture2D(t,vU-o).b);
 c+=texture2D(b,vU).rgb*.17;
 float a=atan(d.y,d.x*uAsp), id=floor(a*26.), sl=step(.80,h(id*7.3+floor(uT*9.+h(id)*9.)))*smoothstep(.5,0.,abs(fract(a*26.)-.5))*smoothstep(.34,.75,r)*smoothstep(.45,1.,uSpeed); c+=vec3(1.,.93,.84)*sl*.16;
 c=mix(vec3(dot(c,vec3(.3,.55,.15))),c,uSat); c*=.86; c=aces(c); c=pow(c,vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.22); c*=1.-.42*smoothstep(.36,.95,r); c=mix(c,vec3(1.,.97,.9),clamp(uFlash,0.,1.)); c+=(h(dot(gl_FragCoord.xy,vec2(12.98,78.23))+fract(uT)*61.)-.5)*.014; gl_FragColor=vec4(c*uFade,1.); }`);
  }
  size(w, h) {
    const [cap, ms] = this.ladder[this.q], pr = Math.min(window.devicePixelRatio || 1, cap), W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(h * pr)); if (W === this.pw && H === this.ph && ms === this.ms && w === this.W && h === this.Hh) return; this.pw = W; this.ph = H; this.ms = ms; this.W = w; this.Hh = h;
    this.r.setSize(W, H, false); const T = THREE, ty = this.hf ? T.HalfFloatType : T.UnsignedByteType, o = { type: ty, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, generateMipmaps: false };
    if (this.rt) { this.rt.dispose(); this.mips.forEach(m => m.dispose()); }
    this.rt = new T.WebGLRenderTarget(W, H, Object.assign({}, o, { depthBuffer: true, samples: ms })); this.mips = []; let a = W, b = H; for (let i = 0; i < 6; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.mips.push(new T.WebGLRenderTarget(a, b, o)); }
  }
  pass(m, rt) { this.quad.material = m; this.r.setRenderTarget(rt); this.r.render(this.qs, this.qc); }
  draw(scene, cam) {
    const r = this.r, p = this.post; r.setRenderTarget(this.rt); r.clear(true, true, false); r.render(scene, cam);
    let src = this.rt; const D = this.mDown.uniforms, Up = this.mUp.uniforms;
    this.mips.forEach((m, i) => { D.t.value = src.texture; D.p.value.set(1 / src.width, 1 / src.height); D.k.value = i ? 0 : 1; this.pass(this.mDown, m); src = m; });
    for (let i = this.mips.length - 1; i > 0; i--) { const s = this.mips[i]; Up.t.value = s.texture; Up.p.value.set(1 / s.width, 1 / s.height); Up.k.value = .92; this.pass(this.mUp, this.mips[i - 1]); }
    p.t.value = this.rt.texture; p.b.value = this.mips[0].texture; p.uFlash.value = this.flash * this.flash * (this.motion < 1 ? .35 : 1); p.uT.value = this.U.uTime.value % 100; p.uAsp.value = this.W / this.Hh; this.pass(this.mFin, null);
  }
  /* Time real frames on this GPU and pick the best quality that leaves room to spare */
  tune(w, h) {
    const gl = this.r.getContext(), px = new Uint8Array(4), sync = () => { this.r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    const time = q => { this.q = q; this.size(w, h); const go = n => { for (let i = 0; i < n; i++) this.draw(this.scene, this.cam); sync(); }; go(1); const t0 = performance.now(); go(1); const a = performance.now(); go(7); return Math.max(.05, (performance.now() - a - (a - t0)) / 6); };
    const mp = q => { const p = Math.min(window.devicePixelRatio || 1, this.ladder[q][0]); return w * h * p * p / 1e6; }, f = { 0: 1, 2: 1.43, 4: 1.7 };
    const a = time(5), b = time(7), k = Math.max(.01, (a - b) / Math.max(.01, mp(5) - mp(7))), base = Math.max(0, a - k * mp(5)), cost = q => (base + k * mp(q) * f[this.ladder[q][1]]) * 1.3;
    let q = this.low ? 2 : 0; while (q < 7 && cost(q) > 11) q++; this.q = q; this.size(w, h); return { a, b, q, ms: cost(q) };
  }
  /* Compile every shader up front so nothing hitches mid-run */
  warm(S) { const v = []; this.scene.traverse(o => { if (o.isMesh) { v.push([o, o.visible]); o.visible = true; } }); this.r.compile(this.scene, this.cam); this.r.compile(this.gscene, this.gcam); const ig = [this.ck.ig, this.pt.ig]; this.r.setRenderTarget(this.mips[3]); this.r.render(this.scene, this.cam); this.r.setRenderTarget(null); for (const [o, k] of v) o.visible = k; }
}
function U_time(g) { return g.U.uTime.value; }
