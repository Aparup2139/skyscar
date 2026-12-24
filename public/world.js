'use strict';
/* SKYSCAR world: one finite planet that wraps around. Heights live in a 1024x1024 map
   that both the physics and the graphics read, so carving a scar changes both. */
const WORLD = 8192, N = 1024, CELL = 8, OC = 32, ON = 256, MASK = N - 1;

/* Elements. Order matters: 0 jungle, 1 ocean, 2 crystal, 3 lava, 4 volt, 5 ice */
const ELEMENTS = [
  { land: 'Glowwood',      wave: 'Wildwave',  col: '#5dff9b' },
  { land: 'Tidal deep',    wave: 'Tsunami',   col: '#25d5ff' },
  { land: 'Crystal waste', wave: 'Glassquake', col: '#ff6fd0' },
  { land: 'Lava fields',   wave: 'Lava surge', col: '#ff6a1f' },
  { land: 'Neon city',     wave: 'Megavolt',  col: '#8f8bff' },
  { land: 'Glacier',       wave: 'Avalanche', col: '#c9f3ff' }
];

/* Object types: [element, minHeight, maxHeight, width/height ratio, name] */
const TYPES = [
  [0, 16, 30, .42], [0, 18, 36, .75],
  [1, 14, 22, .95], [1, 20, 46, .55],
  [2, 14, 30, .75], [2, 34, 64, .34],
  [3, 14, 34, .75], [3, 16, 30, .85],
  [4, 40, 96, .24], [4, 70, 150, .17],
  [5, 18, 44, .55], [5, 26, 58, .5]
];
const T_NEEDLE = 12;

function rng(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

/* Periodic gradient noise */
function makeNoise(seed) {
  const r = rng(seed), p = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { p[i] = i; const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0, t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  return function (x, y, P, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[p[(x0 + s) & 255] + (y0 & 255)], b = p[p[(x1 + s) & 255] + (y0 & 255)];
    const c = p[p[(x0 + s) & 255] + (y1 & 255)], d = p[p[(x1 + s) & 255] + (y1 & 255)];
    const n00 = gx[a] * fx + gy[a] * fy, n10 = gx[b] * (fx - 1) + gy[b] * fy;
    const n01 = gx[c] * fx + gy[c] * (fy - 1), n11 = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    const n0 = n00 + u * (n10 - n00), n1 = n01 + u * (n11 - n01);
    return n0 + v * (n1 - n0);
  };
}

class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.H0 = new Float32Array(N * N); this.H = new Float32Array(N * N);
    this.D = new Float32Array(N * N); this.Rim = new Float32Array(N * N);
    this.nrm = new Uint8Array(N * N * 4);          // normal x, normal z, sunlight, scar depth
    this.sc = new Uint8Array(N * N * 4);           // heat, element, -, -
    this.M = N / 2;
    this.wA = new Uint8Array(this.M * this.M * 4); // glowwood, ocean, crystal, lava
    this.wB = new Uint8Array(this.M * this.M * 4); // city, glacier, -, -
    this.dirty = [];
    this.sun = [0.62, 0.36, 0.70];
    const l = Math.hypot(...this.sun); this.sun = this.sun.map(v => v / l);
    this.name = this.makeName();
  }
  makeName() {
    const r = rng(this.seed ^ 0x51ab), a = ['Ve', 'Ka', 'Or', 'Thu', 'Zy', 'Mi', 'Ae', 'Bra', 'Eo', 'Nu', 'Sol', 'Ix'],
      b = ['ra', 'lo', 'the', 'mbi', 'xa', 'ndo', 'ri', 'qua', 'sse', 'vo'], c = ['n', 'th', 'ris', 'x', 'mir', 'dun', 'lia', 'gar', 's', 'ne'];
    const k = q => q[(r() * q.length) | 0];
    return k(a) + k(b) + k(c);
  }

  /* Build in slices so the loading bar can move */
  async build(progress) {
    const S = 5, SW = WORLD / S, r = rng(this.seed ^ 0x9e37), pn = this.pn = makeNoise(this.seed);
    const ids = new Array(S * S).fill(-1), used = [0, 0, 0, 0, 0, 0], sites = [];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const near = new Set();
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) near.add(ids[((j + a + S) % S) * S + (i + b + S) % S]);
      let best = -1, bs = 1e9;
      for (let e = 0; e < 6; e++) { const s = used[e] + (near.has(e) ? 3 : 0) + r() * .9; if (s < bs) { bs = s; best = e; } }
      ids[j * S + i] = best; used[best]++;
      sites.push({ x: (i + .5 + (r() - .5) * .55) * SW, z: (j + .5 + (r() - .5) * .55) * SW, e: best });
    }
    this.sites = sites;
    const M = this.M, wt = new Float64Array(6), ds = new Float64Array(9), es = new Int8Array(9);
    for (let j = 0; j < N; j++) {
      const z = j * CELL;
      for (let i = 0; i < N; i++) {
        const x = i * CELL, k = j * N + i;
        const wx = x + pn(x / 512, z / 512, 16, 3) * 330 + pn(x / 128, z / 128, 64, 5) * 60;
        const wz = z + pn(x / 512, z / 512, 16, 9) * 330 + pn(x / 128, z / 128, 64, 11) * 60;
        const ci = Math.floor(wx / SW), cj = Math.floor(wz / SW);
        let dm = 1e9, q = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const ii = ci + b, jj = cj + a, si = ((ii % S) + S) % S, sj = ((jj % S) + S) % S, s = sites[sj * S + si];
          const dx = wx - (s.x + (ii - si) * SW), dz = wz - (s.z + (jj - sj) * SW), d = Math.sqrt(dx * dx + dz * dz);
          ds[q] = d; es[q++] = s.e; if (d < dm) dm = d;
        }
        wt.fill(0); let sum = 0;
        for (q = 0; q < 9; q++) { const w = Math.exp((dm - ds[q]) / 34); wt[es[q]] += w; sum += w; }
        for (q = 0; q < 6; q++) wt[q] /= sum;
        const big = pn(x / (WORLD / 6), z / (WORLD / 6), 6, 21), roll = pn(x / (WORLD / 18), z / (WORLD / 18), 18, 33),
          roll2 = pn(x / (WORLD / 37), z / (WORLD / 37), 37, 45), rid = 1 - Math.abs(pn(x / (WORLD / 26), z / (WORLD / 26), 26, 57)) * 2.4,
          fine = pn(x / 64, z / 64, 128, 69);
        let h = big * 90 + fine * 1.1;
        h += wt[0] * (roll * 88 + roll2 * 14);
        h += wt[1] * (-20 + roll * 46);
        h += wt[2] * (roll * 64 + rid * 24 - 8);
        h += wt[3] * (roll * 96 + rid * 20 + 6);
        h += wt[4] * (roll * 44 + 4);
        h += wt[5] * (roll * 112 + roll2 * 8 + 10);
        this.H0[k] = h;
        if (!(i & 1) && !(j & 1)) {
          const m = ((j >> 1) * M + (i >> 1)) * 4;
          for (q = 0; q < 4; q++) this.wA[m + q] = wt[q] * 255 + .5;
          this.wB[m] = wt[4] * 255 + .5; this.wB[m + 1] = wt[5] * 255 + .5; this.wB[m + 3] = 255;
        }
      }
      if ((j & 63) === 63) await progress(j / N * .7);
    }
    /* Volcano cones: the biggest natural ramps on the planet */
    this.cones = [];
    for (const s of sites) if (s.e === 3) {
      this.cones.push(s);
      const R = 420, i0 = Math.floor((s.x - R) / CELL), i1 = Math.ceil((s.x + R) / CELL), j0 = Math.floor((s.z - R) / CELL), j1 = Math.ceil((s.z + R) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i * CELL - s.x, j * CELL - s.z), f = sstep(R, 40, d);
        this.H0[(j & MASK) * N + (i & MASK)] += f * f * 125 - 34 * sstep(62, 20, d);
      }
    }
    this.H.set(this.H0);
    await progress(.75);
    this.light(); await progress(.86);
    this.normals(0, 0, N, N); await progress(.93);
    this.objects(); await progress(1);
  }

  /* Long soft shadows baked by marching towards the low sun */
  light() {
    const H = this.H0, sx = this.sun[0], sz = this.sun[2], l = Math.hypot(sx, sz), dx = sx / l, dz = sz / l, tan = this.sun[1] / l;
    const steps = [1.5, 3, 5, 7.5, 11, 15, 20, 27, 36, 48], ox = steps.map(s => Math.round(dx * s)), oz = steps.map(s => Math.round(dz * s)),
      up = steps.map((s, i) => Math.hypot(ox[i], oz[i]) * CELL * tan), n = steps.length, wid = steps.map(s => 2 + s * .9);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = H[j * N + i]; let v = 1;
      for (let s = 0; s < n; s++) {
        const o = (H[((j + oz[s]) & MASK) * N + ((i + ox[s]) & MASK)] - h - up[s]) / wid[s];
        if (o > 0) { v = Math.min(v, 1 - o); if (v <= 0) { v = 0; break; } }
      }
      this.nrm[(j * N + i) * 4 + 2] = v * 255;
    }
  }
  normals(i0, j0, w, h) {
    const H = this.H, o = this.nrm, D = this.D;
    for (let jj = j0; jj < j0 + h; jj++) for (let ii = i0; ii < i0 + w; ii++) {
      const i = ii & MASK, j = jj & MASK, k = j * N + i;
      const gx = (H[j * N + ((i + 1) & MASK)] - H[j * N + ((i - 1) & MASK)]) / (2 * CELL),
        gz = (H[((j + 1) & MASK) * N + i] - H[((j - 1) & MASK) * N + i]) / (2 * CELL), l = 1 / Math.sqrt(gx * gx + gz * gz + 1);
      o[k * 4] = (-gx * l * .5 + .5) * 255 + .5; o[k * 4 + 1] = (-gz * l * .5 + .5) * 255 + .5; o[k * 4 + 3] = D[k] * 255;
    }
  }

  h(x, z) {
    x /= CELL; z /= CELL;
    const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, H = this.H,
      a = (j & MASK) * N, b = ((j + 1) & MASK) * N, c = i & MASK, d = (i + 1) & MASK;
    const p = H[a + c], q = H[a + d], r = H[b + c], s = H[b + d];
    return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v;
  }
  /* Smoothed height for riding: no chatter from small bumps */
  sm(x, z) { return (this.h(x + 15, z) + this.h(x - 15, z) + this.h(x, z + 15) + this.h(x, z - 15) + this.h(x, z)) * .2; }
  depth(x, z) { return this.D[(Math.round(z / CELL) & MASK) * N + (Math.round(x / CELL) & MASK)]; }
  heat(x, z) { return this.sc[((Math.round(z / CELL) & MASK) * N + (Math.round(x / CELL) & MASK)) * 4]; }
  biome(x, z) {
    const m = this.M - 1, k = ((Math.round(z / 16) & m) * this.M + (Math.round(x / 16) & m)) * 4, A = this.wA, B = this.wB;
    let b = 0, v = A[k];
    for (let q = 1; q < 4; q++) if (A[k + q] > v) { v = A[k + q]; b = q; }
    if (B[k] > v) { v = B[k]; b = 4; } if (B[k + 1] > v) { v = B[k + 1]; b = 5; }
    this.bw = v / 255;
    return b;
  }

  objects() {
    const K = ON * ON, r = rng(this.seed ^ 0x77), pn = this.pn;
    this.oT = new Int8Array(K).fill(-1); this.oX = new Float32Array(K); this.oZ = new Float32Array(K);
    this.oH = new Float32Array(K); this.oW = new Float32Array(K); this.oR = new Float32Array(K); this.oS = new Float32Array(K);
    this.gone = new Uint8Array(K); this.dead = new Uint8Array(K);
    for (let j = 0; j < ON; j++) for (let i = 0; i < ON; i++) {
      const k = j * ON + i, r1 = r(), r2 = r(), r3 = r(), r4 = r(), r5 = r(), r6 = r();
      const cx = (i + .5) * OC, cz = (j + .5) * OC, b = this.biome(cx, cz);
      const cl = pn(i / 6.4, j / 6.4, 40, 81) * 1.5 + pn(i / 3.2, j / 3.2, 80, 93) * .5;     // groves and clearings
      const dens = [.62, .30, .50, .46, .80, .46][b] + cl * [1.0, .6, 1.0, .9, .7, .9][b];
      const J = b === 4 ? 3 : 24, x = cx + (r2 - .5) * J, z = cz + (r3 - .5) * J;
      this.oX[k] = x; this.oZ[k] = z; this.oS[k] = r6; this.oR[k] = b === 4 ? ((r4 * 4) | 0) * Math.PI / 2 : r4 * Math.PI * 2;
      if (r1 > .988 && b !== 4) { this.oT[k] = T_NEEDLE; this.oH[k] = 52 + r5 * 26; this.oW[k] = 15; continue; }
      if (r1 > dens || this.bw < .55) continue;
      const big = r4 * r4 + Math.max(0, cl) * .5 > .62, t = b * 2 + (big ? 1 : 0), T = TYPES[t];
      const h = lerp(T[1], T[2], b === 4 ? clamp(r5 * .6 + cl * .8, 0, 1) : r5);
      this.oT[k] = t; this.oH[k] = h; this.oW[k] = b === 4 ? 15 + r2 * 6 : h * T[3];
    }
    /* Cores: tall beams you can see from far away. Most hold a different element from the land around them. */
    this.cores = [];
    const G = 11, gs = WORLD / G;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (i + .2 + r() * .6) * gs, z = (j + .2 + r() * .6) * gs, b = this.biome(x, z);
      const e = r() < .72 ? (b + 1 + ((r() * 5) | 0)) % 6 : b;
      this.cores.push({ x, z, e, dead: false, id: this.cores.length });
    }
  }
  resetRun() { this.dead.set(this.gone); for (const c of this.cores) c.dead = false; }
  oy(k) { return this.h(this.oX[k], this.oZ[k]) - .6; }

  /* Press the wave into the ground. Repeating a stamp never digs deeper than its own depth. */
  stamp(x, z, r, dep, el, hot) {
    const R = r * 1.8, i0 = Math.floor((x - R) / CELL), i1 = Math.ceil((x + R) / CELL), j0 = Math.floor((z - R) / CELL), j1 = Math.ceil((z + R) / CELL);
    const D = this.D, Rim = this.Rim, H = this.H, H0 = this.H0, sc = this.sc;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = Math.hypot(i * CELL - x, j * CELL - z) / r, k = (j & MASK) * N + (i & MASK);
      const d = (1 - sstep(.3, 1.05, q)) * dep, e = (q - 1.22) / .3, m = Math.exp(-e * e) * dep;
      if (d > D[k]) D[k] = d;
      if (m > Rim[k]) Rim[k] = m;
      H[k] = H0[k] - 23 * D[k] + 6 * Rim[k] * (1 - D[k]);
      if (q < 1.75) sc[k * 4 + 1] = (el + .5) / 6 * 255;
      if (hot) { const v = d / dep * 255; if (v > sc[k * 4]) sc[k * 4] = v; }
    }
    return [i0, j0, i1 - i0 + 1, j1 - j0 + 1];
  }
  carve(x, z, r, dep, el) {
    const b = this.stamp(x, z, r, dep, el, true);
    this.normals(b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2);
    this.dirty.push([b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2]);
  }
  /* A finished run's path, [x,z,x,z...], baked in as cold glass */
  addScar(p, el) {
    if (!Array.isArray(p) || p.length < 4) return;
    const good = v => typeof v === 'number' && isFinite(v) && Math.abs(v) < 4e5;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
      if (!good(x0) || !good(z0) || !good(x1) || !good(z1)) return;
      const l = Math.hypot(x1 - x0, z1 - z0); if (l > 400) continue;
      const n = Math.max(1, Math.round(l / 10));
      for (let s = 0; s <= n; s++) this.stamp(lerp(x0, x1, s / n), lerp(z0, z1, s / n), 25, .95, el, false);
    }
    this.stamp(p[0], p[1], 62, 1, el, false);
  }
  /* After loading old scars, or once this run's scar has cooled */
  settle() {
    for (let k = 0; k < N * N; k++) this.sc[k * 4] = 0;
    this.normals(0, 0, N, N);
    for (let k = 0; k < ON * ON; k++) if (this.oT[k] >= 0 && this.depth(this.oX[k], this.oZ[k]) > .55) this.gone[k] = 1;
    this.full = true;
  }
}
if (typeof module !== 'undefined') module.exports = { World, WORLD, N, CELL, OC, ON, MASK, ELEMENTS, TYPES, T_NEEDLE, rng, clamp, lerp, sstep, makeNoise };
