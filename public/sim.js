'use strict';
/* SKYSCAR rules. No graphics in here: step(dt, input) moves the game on and fills `ev` with what happened. */
const G0 = 112;
const FUSIONS = {
  '01': ['Monsoon', 'reach'], '02': ['Crystal bloom', 'score'], '03': ['Firestorm', 'reach'], '04': ['Live wire', 'reach'], '05': ['Hard frost', 'score'],
  '12': ['Prism tide', 'score'], '13': ['Steam burst', 'launch'], '14': ['Superstorm', 'reach'], '15': ['Berg breaker', 'launch'],
  '23': ['Molten glass', 'score'], '24': ['Laser show', 'reach'], '25': ['Diamond dust', 'score'],
  '34': ['Plasma storm', 'reach'], '35': ['Steam cannon', 'launch'], '45': ['Superconductor', 'launch']
};

class Sim {
  constructor(world) { this.w = world; this.ev = []; this.state = 'idle'; this.stats = this.blank(); }
  blank() { return { perfects: 0, smashes: 0, cores: 0, fusions: 0, air: 0, distance: 0, scar: 0, lands: 0, overloads: 0, spins: 0, mult: 1, score: 0, time: 0, gates: 0, shaves: 0 }; }

  start(seed) {
    const r = this.r = rng(seed), w = this.w; w.resetRun();
    /* Land somewhere with something to smash */
    let bx = 0, bz = 0, by = 0, best = -1;
    for (let t = 0; t < 14; t++) {
      const x = r() * WORLD, z = r() * WORLD, a = r() * Math.PI * 2; let s = 0;
      for (let d = 60; d < 900; d += 32) for (let o = -48; o <= 48; o += 32) {
        const i = Math.floor((x + Math.sin(a) * d - Math.cos(a) * o) / OC) & (ON - 1), j = Math.floor((z + Math.cos(a) * d + Math.sin(a) * o) / OC) & (ON - 1), T = w.oT[j * ON + i];
        if (T >= 0 && T !== T_NEEDLE && !w.gone[j * ON + i]) s++;
      }
      if (w.biome(x, z) === 1) s *= .7;
      if (s > best) { best = s; bx = x; bz = z; by = a; }
    }
    this.bx = bx; this.bz = bz; this.yaw = by;
    this.x = bx; this.z = bz; this.off = 0; this.offV = 0; this.u = 0; this.blast = 40; this.hot = 0;
    this.gates = []; let o = 0;
    for (let i = 0; i < 7; i++) { o = clamp(o + (r() - .5) * 230, -150, 150); if (i === 0) o *= .4; this.gates.push({ u: .17 + i * .105, o, hit: 0 }); }
    this.steer = 0; this.v = 0; this.vy = 0; this.E = .5; this.grounded = true; this.t = 0; this.st = 0;
    this.el = 0; this.prevEl = 0; this.elMix = 1; this.elCount = 0; this.elCand = 0; this.chain = 0; this.mult = 1; this.score = 0;
    this.over = 0; this.reach = 0; this.dbl = 0; this.airT = 0; this.spin = 0; this.spinV = 0; this.H = 0; this.hw = 20; this.slope = 0; this.streak = 0;
    this.stats = this.blank(); this.lands = new Set(); this.path = []; this.carveD = 0; this.land = -1; this.inScar = 0; this.stun = 0; this.dive = false;
    this.state = 'fall'; this.L = 3470; this.fallPos();
  }
  dir() { this.fx = Math.sin(this.yaw); this.fz = Math.cos(this.yaw); this.rx = -this.fz; this.rz = this.fx; }
  fallPos() {
    this.dir(); const k = 1 - this.u;
    this.x = this.bx - this.fx * 2300 * k + this.rx * this.off; this.z = this.bz - this.fz * 2300 * k + this.rz * this.off;
    const g = this.w.sm(this.bx + this.rx * this.off, this.bz + this.rz * this.off);
    this.y = lerp(g, 2600, k); this.alt = this.y - g;
  }
  emit(t, o) { o = o || {}; o.t = t; this.ev.push(o); }

  step(dt, inp) {
    this.t += dt; this.st += dt; this.dive = !!inp.dive;
    this.steer += (clamp(inp.steer || 0, -1, 1) - this.steer) * Math.min(1, dt * 10);
    if (this.state === 'fall') this.fall(dt);
    else if (this.state === 'impact') this.impact(dt);
    else if (this.state === 'surf') this.surf(dt);
    else if (this.state === 'dying') this.dying(dt);
  }

  fall(dt) {
    const sp = lerp(300, 500, this.hot) * (this.dive ? 1.12 : 1);
    this.hot += ((this.dive ? 1 : 0) - this.hot) * Math.min(1, dt * 2.2);
    if (this.dive) this.blast = Math.min(100, this.blast + 2.4 * dt);
    this.offV += this.steer * 900 * dt; this.offV *= Math.exp(-dt * 3.4); this.off = clamp(this.off + this.offV * dt, -260, 260);
    const u0 = this.u; this.u = Math.min(1, this.u + sp * dt / this.L);
    this.fallPos();
    for (const g of this.gates) if (!g.hit && u0 < g.u && this.u >= g.u) {
      if (Math.abs(g.o - this.off) < 46) { g.hit = 1; this.stats.gates++; this.blast = Math.min(100, this.blast + 7); this.emit('gate', { n: this.stats.gates, x: this.x, y: this.y, z: this.z }); }
      else { g.hit = 2; this.emit('miss'); }
    }
    if (this.u >= 1) {
      this.bx += this.rx * this.off; this.bz += this.rz * this.off; this.x = this.bx; this.z = this.bz;
      const b = this.blast / 100; this.state = 'impact'; this.st = 0; this.E = .34 + .5 * b;
      this.el = this.prevEl = this.elCand = this.w.biome(this.x, this.z); this.elMix = 1; this.land = this.el; this.lands.add(this.el);
      this.y = this.w.sm(this.x, this.z);
      this.emit('impact', { b, x: this.x, y: this.y, z: this.z, el: this.el });
      this.w.carve(this.x, this.z, 46 + 40 * b, 1, this.el);
      this.path.push(Math.round(this.x), Math.round(this.z)); this.pd = 0;
      this.blastAround(this.x, this.z, 70 + 80 * b, 1);
    }
  }

  impact(dt) {
    const T = 1.75, k = Math.min(1, this.st / T), e = k * k * (3 - 2 * k), b = this.blast / 100, d = 170 * e;
    const nx = this.bx + this.fx * d, nz = this.bz + this.fz * d; this.move(nx, nz);
    this.y = this.w.sm(nx, nz); this.waveSize(dt, k);
    if (k >= 1) { this.state = 'surf'; this.st = 0; this.v = 135 + 75 * b; this.grounded = true; this.vy = 0; this.emit('surf'); }
  }
  move(nx, nz) {
    const d = Math.hypot(nx - this.x, nz - this.z); this.x = nx; this.z = nz; this.stats.distance += d; this.carveD += d; this.pd += d;
    if (this.carveD > 8) { this.carveD = 0; const k = 24 + this.H * .5; this.w.carve(nx - this.fx * k, nz - this.fz * k, 20 + 9 * this.E, .95, this.el); }
    if (this.pd > 48) { this.pd = 0; this.path.push(Math.round(nx - this.fx * 24), Math.round(nz - this.fz * 24)); }
    return d;
  }
  waveSize(dt, k) {
    const tH = (12 + 30 * this.E + (this.over > 0 ? 10 : 0)) * k, tw = (17 + 36 * this.E) * (this.reach > 0 ? 1.75 : 1) * (this.over > 0 ? 1.3 : 1);
    this.H += (tH - this.H) * Math.min(1, dt * 5); this.hw += (tw - this.hw) * Math.min(1, dt * 5);
    this.elMix = Math.min(1, this.elMix + dt * 1.6);
  }

  surf(dt) {
    const w = this.w; this.stats.time += dt;
    this.yaw -= this.steer * (this.grounded ? 1.3 : .8) * dt; this.dir();
    this.over = Math.max(0, this.over - dt); this.reach = Math.max(0, this.reach - dt); this.dbl = Math.max(0, this.dbl - dt); this.stun = Math.max(0, this.stun - dt);
    /* Speed the wave wants to hold */
    const oldScar = w.depth(this.x, this.z) > .4 && w.heat(this.x, this.z) < 20;
    this.inScar = clamp(this.inScar + (oldScar && this.grounded ? dt * 4 : -dt * 2), 0, 1);
    const vt = 118 + 78 * this.E + this.inScar * 70 + (this.over > 0 ? 45 : 0) - (this.stun > 0 ? 45 : 0);
    const e = 9, s = (w.sm(this.x + this.fx * e, this.z + this.fz * e) - w.sm(this.x - this.fx * e, this.z - this.fz * e)) / (2 * e); this.slope = s;
    let d;
    if (this.grounded) {
      const sn = s / Math.sqrt(1 + s * s), dive = this.dive;
      this.v += -G0 * sn * (s < 0 ? (dive ? 1.9 : .8) : (dive ? 1.35 : .7)) * dt;
      this.v += (vt - this.v) * (this.v > vt ? .30 : .85) * dt; this.v = clamp(this.v, 70, 400);
      d = this.move(this.x + this.fx * this.v * dt, this.z + this.fz * this.v * dt);
      const vyN = s * this.v, ny = w.sm(this.x, this.z);
      if (!dive && vyN < this.vy - G0 * dt && this.vy > 6) {
        this.grounded = false; this.vy = Math.max(this.vy, 20) * 1.06; this.airT = 0; this.spin = 0; this.y = Math.max(ny, this.y + this.vy * dt); this.emit('takeoff', { vy: this.vy });
      } else { this.vy = vyN; this.y = ny; }
    } else {
      this.airT += dt; this.stats.air = Math.max(this.stats.air, this.airT);
      this.vy -= G0 * (this.dive ? 3.3 : .86) * dt; this.v += (vt - this.v) * .12 * dt; if (this.dive) this.v += 26 * dt;
      this.y += this.vy * dt; this.move(this.x + this.fx * this.v * dt, this.z + this.fz * this.v * dt);
      this.spinV += (-this.steer * (Math.abs(this.steer) > .45 ? 8.5 : 0) - this.spinV) * Math.min(1, dt * 6); this.spin += this.spinV * dt;
      const g = w.sm(this.x, this.z);
      if (this.y <= g) this.touch(g, s);
    }
    if (oldScar && this.grounded) this.stats.scar += this.v * dt;
    this.waveSize(dt, 1);
    this.sweep();
    if (this.state !== 'surf') return;
    /* The wave is always dying */
    if (this.st > 3 && this.over <= 0) this.E -= (.058 + .0006 * this.st) * dt;
    this.chain = Math.max(0, this.chain - (1 + this.chain * .06) * dt);
    this.setMult();
    this.score += this.v * dt * .06 * this.mult;
    const b = w.biome(this.x, this.z);
    if (b !== this.land && w.bw > .7) { this.land = b; this.lands.add(b); this.stats.lands = this.lands.size; this.emit('land', { b }); }
    this.stats.score = Math.round(this.score); this.stats.mult = Math.max(this.stats.mult, this.mult);
    if (this.E <= 0) { this.E = 0; this.state = 'dying'; this.st = 0; this.emit('dying'); }
  }
  setMult() { this.mult = Math.min(10, 1 + Math.floor(this.chain / 10)); }
  gain(e) {
    this.E += e * (1.3 - .62 * this.E);
    if (this.E >= 1) { this.E = 1; if (this.over <= 0 && this.st > 6) { this.over = 6; this.stats.overloads++; this.E = .7; this.emit('overload'); } }
  }

  touch(g, s) {
    this.y = g; this.grounded = true;
    const ang = Math.atan2(this.vy, this.v) - Math.atan(s), turns = Math.floor((Math.abs(this.spin) + .7) / (Math.PI * 2)), air = this.airT;
    if (turns > 0) { this.stats.spins += turns; const p = 200 * turns * this.mult; this.score += p; this.chain += 6 * turns; this.gain(.03 * turns); this.emit('spin', { n: turns, p }); }
    if (air > .35 && s < -.05 && Math.abs(ang) < .44) {
      this.stats.perfects++; this.streak++; this.v = Math.min(400, this.v + 34); this.chain += 8; this.gain(.085 + Math.min(.05, this.streak * .01));
      const p = 100 * Math.min(6, this.streak) * this.mult; this.score += p; this.emit('perfect', { n: this.streak, p });
    } else if (this.dive && this.vy < -120) {
      const R = 44 + Math.min(60, -this.vy * .16); this.streak = 0; const n = this.blastAround(this.x, this.z, R, 1);
      this.v *= .9; this.emit('slam', { R, n });
    } else { if (air > .5) this.streak = 0; if (ang < -.6) this.v *= .9; this.emit('landed', { vy: this.vy }); }
    this.vy = s * this.v; this.spin = 0; this.spinV = 0;
  }

  smash(k, x, z, f) {
    const w = this.w, T = w.oT[k], h = w.oH[k]; w.dead[k] = 1;
    const el = T === T_NEEDLE ? 5 : TYPES[T][0];
    this.stats.smashes++; this.chain += .16; this.setMult();
    const dbl = (this.dbl > 0 ? 2 : 1) * (this.over > 0 ? 2 : 1);
    this.score += (2 + h * .11) * this.mult * dbl; this.gain((.0019 + h * .000022) * f);
    if (T !== T_NEEDLE && el !== this.el) {
      if (this.elCand !== el) { this.elCand = el; this.elCount = 0; }
      if (++this.elCount > 9) this.setEl(el, true);
    } else this.elCount = 0;
    this.emit('smash', { x, y: w.oy(k), z, T, h, w: w.oW[k], el, s: w.oS[k] });
  }
  setEl(e, say) { if (e === this.el) return; this.prevEl = this.el; this.el = e; this.elMix = 0; this.elCount = 0; if (say) this.emit('convert', { e }); }

  blastAround(x, z, R, f) {
    const w = this.w, c = Math.ceil(R / OC) + 1, ci = Math.floor(x / OC), cj = Math.floor(z / OC); let n = 0;
    for (let j = cj - c; j <= cj + c; j++) for (let i = ci - c; i <= ci + c; i++) {
      const ii = i & (ON - 1), jj = j & (ON - 1), k = jj * ON + ii; if (w.oT[k] < 0 || w.dead[k] || w.oT[k] === T_NEEDLE) continue;
      const px = w.oX[k] + (i - ii) * OC, pz = w.oZ[k] + (j - jj) * OC;
      if (Math.hypot(px - x, pz - z) < R) { this.smash(k, px, pz, f); n++; }
    }
    return n;
  }

  sweep() {
    const w = this.w, hw = this.hw, c = Math.ceil((hw + 30) / OC) + 1, ci = Math.floor(this.x / OC), cj = Math.floor(this.z / OC), fr = 10 + this.H * .45;
    for (let j = cj - c; j <= cj + c; j++) for (let i = ci - c; i <= ci + c; i++) {
      const ii = i & (ON - 1), jj = j & (ON - 1), k = jj * ON + ii, T = w.oT[k]; if (T < 0 || w.dead[k]) continue;
      const px = w.oX[k] + (i - ii) * OC, pz = w.oZ[k] + (j - jj) * OC, ax = px - this.x, az = pz - this.z;
      const lat = ax * this.rx + az * this.rz, fw = ax * this.fx + az * this.fz, al = Math.abs(lat);
      if (T === T_NEEDLE) {
        if (al > 17 || fw > 7 || fw < -9) continue;
        if (this.over > 0 && al < 14) { this.smash(k, px, pz, 4); continue; }
        const top = w.oy(k) + w.oH[k], me = this.y + this.H * .55;
        if (me > top + 1) continue;
        if (al < 7.5) {
          w.dead[k] = 1; this.v *= .55; this.stun = .9; this.E = Math.max(.02, this.E - .17); this.chain = 0; this.streak = 0; this.setMult();
          this.emit('hit', { x: px, y: w.oy(k), z: pz, h: w.oH[k] });
        } else if (fw < 0 && this.shaveK !== k) { this.shaveK = k; this.stats.shaves++; this.gain(.05); this.score += 150 * this.mult; this.chain += 4; this.emit('shave', { p: 150 * this.mult }); }
        continue;
      }
      if (al < hw && fw < fr - al * .22 && fw > -26) this.smash(k, px, pz, 1);
    }
    for (const co of w.cores) {
      if (co.dead) continue;
      const ax = co.x + Math.round((this.x - co.x) / WORLD) * WORLD - this.x, az = co.z + Math.round((this.z - co.z) / WORLD) * WORLD - this.z;
      if (Math.abs(ax) > 90 || Math.abs(az) > 90) continue;
      const lat = Math.abs(ax * this.rx + az * this.rz), fw = ax * this.fx + az * this.fz;
      if (lat < Math.max(26, hw * .72) && fw < 16 && fw > -14) this.core(co, this.x + ax, this.z + az);
    }
  }
  core(co, x, z) {
    co.dead = true; this.stats.cores++; const y = this.w.h(x, z) + 26, a = Math.min(this.el, co.e), b = Math.max(this.el, co.e);
    this.chain += 14; this.setMult();
    if (a === b) { this.gain(.13); const p = 300 * this.mult; this.score += p; this.emit('core', { x, y, z, e: co.e, p }); }
    else {
      const F = FUSIONS['' + a + b]; this.stats.fusions++; this.gain(.17); const p = 500 * this.mult; this.score += p;
      const from = this.el; this.setEl(co.e, false);
      if (F[1] === 'launch') { this.grounded = false; this.vy = 165; this.v = Math.min(400, this.v + 45); this.airT = 0; this.spin = 0; this.y += 1; }
      else if (F[1] === 'reach') this.reach = 7; else this.dbl = 8;
      this.emit('fusion', { x, y, z, e: co.e, from, name: F[0], kind: F[1], p });
    }
    this.blastAround(x, z, 80, .6);
  }
  dying(dt) {
    this.v *= Math.exp(-dt * 1.6); this.dir();
    if (!this.grounded) { this.vy -= G0 * 1.6 * dt; this.y += this.vy * dt; }
    this.move(this.x + this.fx * this.v * dt, this.z + this.fz * this.v * dt);
    const g = this.w.sm(this.x, this.z); if (this.grounded || this.y <= g) { this.y = g; this.grounded = true; }
    this.spin *= Math.exp(-dt * 5); this.H *= Math.exp(-dt * 2.2); this.hw *= Math.exp(-dt * 1.2);
    if (this.st > 1.9) { this.path.push(Math.round(this.x), Math.round(this.z)); this.state = 'over'; this.st = 0; this.emit('over'); }
  }
}
if (typeof module !== 'undefined') module.exports = { Sim, FUSIONS, G0 };
