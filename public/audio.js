'use strict';
/* SKYSCAR sound: every note and crash is synthesised live. The music follows how well you are riding. */
class Sound {
  constructor() { this.on = true; this.ctx = null; this.lv = 0; this.step = 0; this.next = 0; this.last = 0; this.mode = 'title'; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { }); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    let c; try { c = this.ctx = new A(); } catch (e) { return; }
    const g = v => { const n = c.createGain(); n.gain.value = v; return n; };
    this.master = g(this.on ? .66 : 0); const cp = c.createDynamicsCompressor(); cp.threshold.value = -14; cp.ratio.value = 5; cp.attack.value = .004; cp.release.value = .18; this.master.connect(cp); cp.connect(c.destination);
    this.mus = g(.6); this.mf = c.createBiquadFilter(); this.mf.type = 'lowpass'; this.mf.frequency.value = 900; this.mus.connect(this.mf); this.mf.connect(this.master);
    this.duck = g(1); this.duck.connect(this.mus); this.sfx = g(.9); this.sfx.connect(this.master);
    const d = c.createDelay(1), fb = g(.36), df = c.createBiquadFilter(); d.delayTime.value = 60 / 126 * .75; df.type = 'highpass'; df.frequency.value = 500; this.echo = g(.4); this.echo.connect(d); d.connect(df); df.connect(fb); fb.connect(d); df.connect(this.mus);
    const n = c.sampleRate * 2, b = this.nb = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0); let br = 0; const bb = this.bb = c.createBuffer(1, n, c.sampleRate), q = bb.getChannelData(0);
    for (let i = 0; i < n; i++) { a[i] = Math.random() * 2 - 1; br = (br + .02 * a[i]) / 1.02; q[i] = br * 3.4; }
    const loop = (buf, type, f) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const v = g(0); s.connect(fl); fl.connect(v); v.connect(this.sfx); s.start(); return { f: fl.frequency, g: v.gain }; };
    this.wind = loop(b, 'bandpass', 600); this.rum = loop(bb, 'lowpass', 160);
    this.next = c.currentTime + .1; this.tm = setInterval(() => this.sched(), 45);
  }
  mute(m) { this.on = !m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : .66, this.ctx.currentTime, .03); }
  env(g, t, a, v, d) { g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); }
  tone(ty, f, t, a, v, d, out, f2, det) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = ty; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(12, f2), t + a + d); if (det) o.detune.value = det; this.env(g, t, a, v, d); o.connect(g); g.connect(out); o.start(t); o.stop(t + a + d + .03); return g; }
  noise(t, ty, f, q, a, v, d, out, f2, br) { const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = br ? this.bb : this.nb; s.loop = true; fl.type = ty; fl.frequency.setValueAtTime(f, t); fl.Q.value = q; if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a + d); this.env(g, t, a, v, d); s.connect(fl); fl.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + a + d + .03); }
  hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  sched() {
    const c = this.ctx; if (!c || c.state !== 'running') return; const S16 = 60 / 126 / 4; if (this.next < c.currentTime - .2) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .14) {
      const t = this.next, s = this.step++, b = s % 16, bar = Math.floor(s / 16), ch = [[50, 53, 57, 62], [46, 50, 53, 58], [53, 57, 60, 65], [48, 52, 55, 60]][(bar >> 1) & 3], L = this.lv, m = this.mode, M = this.duck; this.next += S16;
      if (s % 32 === 0 && m !== 'hush') for (const n of [0, 1, 2]) for (const dt of [-7, 7]) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(380, t); f.frequency.linearRampToValueAtTime(m === 'fall' ? 2400 : 900 + L * 350, t + S16 * 28); f.connect(M); this.tone('sawtooth', this.hz(ch[n] + (n ? 0 : 0)), t, .5, .05, S16 * 30, f, 0, dt); }
      if (m === 'fall') { if (b % 2 === 0) this.tone('triangle', this.hz(ch[(s >> 1) % 4] + 12 * (1 + ((s >> 3) & 1))), t, .005, .10, .22, this.echo); if (b % 4 === 0) this.noise(t, 'highpass', 7000, 1, .002, .05, .05, M); }
      if (m === 'title' && b % 4 === 0 && (s >> 2) % 3 !== 2) this.tone('sine', this.hz(ch[(s >> 2) % 4] + 12), t, .01, .11, .7, this.echo);
      if (m === 'surf') {
        if (b % 4 === 0) { this.tone('sine', 150, t, .002, .85, .24, M, 42); this.noise(t, 'highpass', 3000, .5, .001, .10, .02, M); this.mus.gain.cancelScheduledValues(t); this.mus.gain.setValueAtTime(.40, t); this.mus.gain.linearRampToValueAtTime(.6, t + S16 * 3); }
        if (b % 4 !== 0) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 7; f.frequency.setValueAtTime(260 + L * 380, t); f.frequency.exponentialRampToValueAtTime(110, t + .15); f.connect(M); this.tone('sawtooth', this.hz(ch[0] - 12 + (b === 7 || b === 15 ? 12 : 0)), t, .004, .34, .14, f); }
        if (b % 4 === 2) this.noise(t, 'highpass', 8000, 1, .001, .15, .06, M); if (L >= 1) this.noise(t, 'highpass', 9500, 1, .001, b % 2 ? .035 : .06, .025, M);
        if (L >= 1 && (b === 4 || b === 12)) { this.noise(t, 'bandpass', 1700, .9, .001, .42, .13, M); this.tone('triangle', 210, t, .001, .22, .08, M, 130); }
        if (L >= 2) { const p = [0, 2, 1, 3, 2, 1, 3, 2][(s >> 0) % 8]; this.tone('square', this.hz(ch[p] + 12 + (L >= 3 && s % 3 === 0 ? 12 : 0)), t, .003, .055 + .012 * L, .11, this.echo); if (L >= 3) this.tone('sawtooth', this.hz(ch[p] + 12), t, .003, .035, .1, M, 0, 9); }
        if (L >= 4 && b % 8 === 0) { const n = [74, 77, 76, 72, 74, 81, 79, 76][(s >> 3) % 8]; this.tone('sawtooth', this.hz(n), t, .02, .085, S16 * 7, this.echo, 0, -8); this.tone('sawtooth', this.hz(n), t, .02, .085, S16 * 7, M, 0, 8); }
      }
    }
  }
  update(S, st) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, set = (p, v, k) => p.setTargetAtTime(v, t, k || .08); let w = 0, wf = 500, r = 0, cut = 900, m = 'title';
    if (st === 'play') {
      if (S.state === 'fall') { m = 'fall'; const k = S.u; w = .10 + .22 * k + .14 * S.hot; wf = 420 + 1500 * k + 900 * S.hot; r = .25 + .5 * S.hot + .4 * k; cut = 1200 + 5000 * k; }
      else if (S.state === 'impact') { m = 'hush'; r = S.st > .3 ? .9 : 0; cut = 700; }
      else if (S.state === 'surf') { m = 'surf'; const k = clamp((S.v - 100) / 220, 0, 1), air = S.grounded ? 0 : 1; w = .05 + .20 * k + air * .12; wf = 450 + 1700 * k + air * 700; r = (S.grounded ? .55 : .2) * (.4 + S.E * .6); this.lv = S.over > 0 ? 5 : Math.min(4, Math.floor(S.mult / 2)); cut = air && S.airT > .5 ? 2600 : 2200 + S.E * 14000; if (S.E < .2) cut = 500 + S.E * 6000; }
      else { m = 'hush'; r = .2 * Math.exp(-S.st); cut = 350; }
    } else if (st === 'pause') { m = 'hush'; cut = 250; }
    this.mode = m; set(this.wind.g, w); set(this.wind.f, wf); set(this.rum.g, r); set(this.mf.frequency, cut, .12);
  }
  ev(e, S) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.on) return; const t = c.currentTime + .005, X = this.sfx, pen = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
    switch (e.t) {
      case 'gate': { const n = 62 + pen[Math.min(10, e.n)]; this.tone('triangle', this.hz(n), t, .004, .3, .45, X); this.tone('sine', this.hz(n + 12), t + .05, .004, .2, .5, X); this.noise(t, 'bandpass', 2500, 2, .01, .12, .25, X, 6000); break; }
      case 'miss': this.tone('sine', 190, t, .01, .16, .25, X, 110); break;
      case 'impact': this.tone('sine', 95, t + .34, .003, .8, 1.9, X, 22); this.noise(t + .34, 'lowpass', 2400, .5, .004, .7, 2.0, X, 90); this.noise(t + .36, 'lowpass', 300, .5, .02, 1.0, 2.4, X, 50, true); this.tone('sawtooth', 60, t + .34, .005, .35, .8, X, 25); break;
      case 'surf': this.step = 0; this.next = t; this.noise(t, 'highpass', 5000, .5, .002, .3, .9, X); break;
      case 'smash': {
        if (t - this.last < .055) return; this.last = t; const r = .85 + Math.random() * .3, k = clamp(e.h / 90, .15, 1), v = .10 + k * .22;
        this.noise(t, 'lowpass', 1100 * r, .7, .002, v, .10 + k * .22, X, 180, k > .4);
        if (e.el === 2 || e.el === 5 || e.el === 4) this.tone('sine', this.hz(86 + pen[(Math.random() * 6) | 0]), t, .001, .045 + .03 * k, .16, X);
        else if (e.el === 3) this.noise(t, 'bandpass', 420 * r, 3, .003, v * .8, .2, X); else this.tone('triangle', 130 * r, t, .002, v * .7, .08, X, 60); break; }
      case 'perfect': { const n = 74 + pen[Math.min(8, e.n - 1)]; [0, 7, 12].forEach((q, i) => this.tone('triangle', this.hz(n + q), t + i * .045, .003, .22, .35, X)); this.noise(t, 'highpass', 4000, .5, .004, .12, .3, X, 9000); this.tone('sine', 120, t, .002, .5, .2, X, 45); break; }
      case 'takeoff': if (e.vy > 45) this.noise(t, 'bandpass', 500, 1.2, .12, .2, .45, X, 2600); break;
      case 'landed': if (e.vy < -40) this.tone('sine', 90, t, .002, .35, .15, X, 40); break;
      case 'slam': this.tone('sine', 110, t, .002, .8, .5, X, 26); this.noise(t, 'lowpass', 1500, .6, .003, .5, .5, X, 120); break;
      case 'core': case 'fusion': this.noise(t, 'bandpass', 300, 1, .18, .3, .5, X, 5000); [0, 3, 7, 12, 15, 19].forEach((q, i) => this.tone('sawtooth', this.hz(62 + q), t + i * .04, .004, .10, .5, X)); this.tone('sine', 140, t, .002, .9, .8, X, 28); break;
      case 'overload': [50, 57, 62, 65, 69, 74].forEach((n, i) => { this.tone('sawtooth', this.hz(n), t + i * .03, .01, .07, 1.3, X, 0, 6); this.tone('square', this.hz(n + 12), t + i * .03, .01, .04, .9, X); }); this.tone('sine', 160, t, .002, .8, 1, X, 24); break;
      case 'hit': this.noise(t, 'lowpass', 900, 1, .001, .8, .4, X, 80); this.tone('square', 150, t, .001, .22, .3, X, 48); break;
      case 'shave': this.noise(t, 'bandpass', 1200, 4, .05, .4, .2, X, 4500); break;
      case 'spin': this.tone('triangle', this.hz(81), t, .003, .2, .25, X); this.tone('triangle', this.hz(86), t + .07, .003, .2, .3, X); break;
      case 'convert': this.tone('sine', this.hz(57), t, .02, .3, .5, X, this.hz(69)); break;
      case 'dying': this.tone('sawtooth', 220, t, .02, .16, 1.5, X, 38); this.noise(t, 'lowpass', 2500, .5, .05, .35, 1.9, X, 60); break;
      case 'click': this.tone('triangle', this.hz(74), t, .002, .18, .1, X); break;
      case 'rank': [62, 66, 69, 74, 78].forEach((n, i) => this.tone('triangle', this.hz(n), t + i * .08, .004, .25, .6, X)); break;
    }
  }
}
