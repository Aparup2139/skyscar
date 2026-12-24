'use strict';
{
  const $ = id => document.getElementById(id), fmt = n => Math.round(n).toLocaleString('en-US'), DEV = location.hash === '#dev';
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('skyscar.' + k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('skyscar.' + k, JSON.stringify(v)); } catch (e) { } } };
  const touch = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  /* One planet a week, starting on Monday, the same for everyone */
  const now = new Date(), day = Math.floor((now.getTime() - now.getTimezoneOffset() * 6e4) / 864e5), week = Math.floor((day + 3) / 7), left = 7 - ((day + 3) % 7);

  const RANKS = [
    ['Spark', [['Land 2 perfect dives in one run', 'perfects', 2], ['Smash 200 things in one run', 'smashes', 200], ['Crack open a core', 'cores', 1]]],
    ['Ember', [['Set off a fusion', 'fusions', 1], ['Stay in the air for 3 seconds', 'air', 3], ['Score 15,000', 'score', 15000]]],
    ['Comet', [['Hit 6 gates on one fall', 'gates', 6], ['Visit 4 lands in one run', 'lands', 4], ['Land 6 perfect dives in one run', 'perfects', 6]]],
    ['Fireball', [['Trigger an overload', 'overloads', 1], ['Spin a full turn and land it', 'spins', 1], ['Score 60,000', 'score', 60000]]],
    ['Bolide', [['Ride 400 m inside an old scar', 'scar', 400], ['Set off 5 fusions in one run', 'fusions', 5], ['Reach a 10x multiplier', 'mult', 10]]],
    ['World-breaker', [['Survive 90 seconds', 'time', 90], ['Smash 2,000 things in one run', 'smashes', 2000], ['Score 200,000', 'score', 200000]]],
    ['Extinction', [['Land 15 perfect dives in one run', 'perfects', 15], ['Trigger 4 overloads in one run', 'overloads', 4], ['Score 500,000', 'score', 500000]]]
  ];
  const BOARDS = ['', '#ff7a2e', '#3df5ff', '#ff5fc4', '#b6ff4a', '#ffd84a', '#a98bff', '#ffffff'];
  const save = { best: store.get('best', 0), rank: store.get('rank', 0), done: store.get('done', []), board: store.get('board', 0), runs: store.get('runs', 0), perf: store.get('perf', 0), name: store.get('name', ''), id: store.get('id', ''), mute: store.get('mute', false) };
  if (!save.id) { save.id = 'r' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('id', save.id); }
  if (!save.name) { save.name = 'Rider ' + (100 + ((Math.random() * 900) | 0)); store.set('name', save.name); }
  let mine = store.get('scars.' + week, []); mine = Array.isArray(mine) ? mine.filter(r => r && typeof r.s === 'number' && Array.isArray(r.p) && r.p.length >= 4) : [];
  let wbest = store.get('wbest.' + week, 0);

  let gfx, world, S, snd = new Sound(), st = 'load', zoom = 0, tscale = 1, slow = 0, slowTo = 1, hintT = 0, endAt = 0, db = null, pilots = [], queue = [], labels = [], shown = -1, lastMult = -1, lastBars = -1, lastEl = -1, lastEln = '';
  snd.on = !save.mute;
  const inp = { steer: 0, dive: false }, keys = {}, ptr = new Map(); let mx = 0, mUse = false, mDown = false;

  /* ---------- controls ---------- */
  const c = $('c');
  c.addEventListener('pointerdown', e => {
    snd.init(); if (st !== 'play') return; e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (_) { }
    if (e.pointerType === 'mouse') { mDown = true; mUse = true; mx = e.clientX; return; }
    ptr.set(e.pointerId, { x0: e.clientX, x: e.clientX, left: e.clientX < innerWidth * .38 });
  });
  const move = e => { if (e.pointerType === 'mouse') { mx = e.clientX; if (Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0) > 0) mUse = true; return; } const p = ptr.get(e.pointerId); if (p) { p.x = e.clientX; const lim = 78; if (p.x - p.x0 > lim) p.x0 = p.x - lim; if (p.x0 - p.x > lim) p.x0 = p.x + lim; } };
  const up = e => { if (e.pointerType === 'mouse') mDown = false; ptr.delete(e.pointerId); };
  addEventListener('pointermove', move, { passive: true }); addEventListener('pointerup', up); addEventListener('pointercancel', up); c.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (!$('about').hidden) { if (e.key === 'Escape') about(false); return; }
    if (e.target === $('nm')) { if (e.key === 'Enter') { $('nm').blur(); drop(); } return; }
    const k = e.code; if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(k) && !(k === 'Space' && e.target.tagName === 'BUTTON' && st !== 'play')) e.preventDefault(); if (e.repeat) return; keys[k] = true; snd.init();
    if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(k)) mUse = false;
    if (k === 'KeyM') mute(); if ((k === 'Escape' || k === 'KeyP') && (st === 'play' || st === 'pause')) pause(st === 'play');
    if (k === 'KeyR' && (st === 'play' || st === 'end')) begin();
    if ((k === 'Space' || k === 'Enter') && e.target.tagName !== 'BUTTON') { if (st === 'title') drop(); else if (st === 'end' && performance.now() > endAt) begin(); }
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  const release = () => { for (const k in keys) keys[k] = false; ptr.clear(); mDown = false; };
  addEventListener('blur', () => { release(); if (st === 'play' && !DEV) pause(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { release(); if (st === 'play') pause(true); if (snd.ctx) snd.ctx.suspend().catch(() => { }); } else if (snd.ctx) snd.ctx.resume().catch(() => { }); });
  function read() {
    let s = 0, d = false, held = false;
    const l = keys.ArrowLeft || keys.KeyA, r = keys.ArrowRight || keys.KeyD; if (l || r) { s = (r ? 1 : 0) - (l ? 1 : 0); held = true; }
    if (keys.Space || keys.ArrowDown || keys.KeyS) d = true;
    if (!held && mUse && !touch) { const q = (mx / innerWidth - .5) * 2.6; s = Math.sign(q) * clamp((Math.abs(q) - .06) / .94, 0, 1); }
    if (mDown) d = true;
    let steerer = null; for (const p of ptr.values()) if (p.left) steerer = p; for (const p of ptr.values()) if (!p.left) { d = true; if (!steerer) steerer = p; }
    if (steerer) { const q = (steerer.x - steerer.x0) / 62; s = Math.sign(q) * clamp((Math.abs(q) - .08) / .92, 0, 1); }
    inp.steer = s; inp.dive = d;
  }

  /* ---------- words on screen ---------- */
  function big(t, sub, k) { const d = document.createElement('div'); d.className = 'wide'; d.textContent = t; d.style.setProperty('--k', k); if (sub) { const s = document.createElement('small'); s.textContent = sub; d.append(s); } $('big').replaceChildren(d); setTimeout(() => d.remove(), 1550); }
  let popN = 0, wasFall = null; function pop(t, k) { const d = document.createElement('div'); d.textContent = t; d.style.setProperty('--k', k || '#fff'); d.style.top = (popN++ % 3) * 32 + 'px'; const P = $('pops'); while (P.childElementCount > 3) P.firstChild.remove(); P.append(d); setTimeout(() => d.remove(), 980); }
  const ec = e => ELEMENTS[e].col;
  $('bars').innerHTML = Array.from({ length: 30 }, (_, i) => { const x = i / 29, h = 16 + 84 * Math.pow(x, 1.7) * (1 - .22 * Math.max(0, (x - .86) / .14)); return `<i style="height:${h}%"></i>`; }).join(''); const bars = [...$('bars').children];
  const icon = () => { $('bm').innerHTML = snd.on ? '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zM16 8.2a5 5 0 0 1 0 7.6v-2.7a2.6 2.6 0 0 0 0-2.2zM16 4.2a9 9 0 0 1 0 15.6v-2.2a7 7 0 0 0 0-11.2z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zM15.5 9.9l1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z"/></svg>'; $('bm').setAttribute('aria-pressed', snd.on); };
  function mute() { snd.init(); snd.mute(snd.on); save.mute = !snd.on; store.set('mute', save.mute); icon(); }

  function hud(dt) {
    const fall = S.state === 'fall', ms = mUse && !touch; if (fall !== wasFall) { wasFall = fall; $('pops').style.top = fall ? '17%' : ''; } $('str').hidden = !ms; if (ms) $('str').firstChild.style.transform = `translateX(${(inp.steer * 60).toFixed(1)}px)`; if (Math.round(S.score) !== shown) { shown = Math.round(S.score); $('sc').textContent = fmt(shown); } $('sc').style.visibility = fall || S.state === 'impact' ? 'hidden' : '';
    const m = S.state === 'surf' ? S.mult : 0; if (m !== lastMult) { lastMult = m; $('mu').style.visibility = m > 1 ? '' : 'hidden'; $('mu').firstChild.textContent = m + 'x'; } if (m > 1) $('mu').querySelector('i').style.transform = `scaleX(${m >= 10 ? 1 : (S.chain % 10) / 10})`;
    const v = fall ? S.blast / 100 : S.E, n = Math.ceil(v * 30 - .001); if (n !== lastBars) { lastBars = n; bars.forEach((b, i) => b.classList.toggle('on', i < n)); }
    const E = $('en').classList; E.toggle('lowe', S.state === 'surf' && S.E < .2); E.toggle('over', S.over > 0); $('warn').style.opacity = S.state === 'surf' && S.E < .2 ? (.2 - S.E) * 3 : 0;
    const el = fall ? 3 : S.el; if (el !== lastEl) { lastEl = el; document.documentElement.style.setProperty('--el', ec(el)); }
    const t = fall ? 'Blast power' : S.over > 0 ? 'Overload' : ELEMENTS[S.el].wave, r = fall ? Math.round(S.blast) + '%' : S.state === 'surf' ? Math.round(S.v * 5.2 / 10) * 10 + ' km/h' : ''; if (t !== lastEln) { lastEln = t; $('eln').textContent = t; } $('elv').textContent = r;
    /* coaching, until the rider has the hang of it */
    let h = ''; if (save.perf < 4 || save.runs < 2) {
      const hold = touch ? 'Hold' : 'Hold Space or click';
      if (fall) h = S.t < 3.4 ? (touch ? 'Touch and slide to steer' : 'Mouse or A and D to steer') : S.t < 6 ? 'Fly through the rings' : '';
      else if (S.state === 'surf' && S.over <= 0) { if (S.grounded) { if (S.slope < -.07 && !S.dive) h = hold + ' to dive downhill'; else if (S.slope > .08 && S.dive) h = 'Let go to fly'; } else if (S.airT > .5) { const x = S.x + S.fx * S.v * .55, z = S.z + S.fz * S.v * .55; if (world.sm(x + S.fx * 9, z + S.fz * 9) < world.sm(x - S.fx * 9, z - S.fz * 9) - 1.6 && !S.dive) h = 'Dive onto the downslope'; } }
    }
    hintT -= dt; if (h) { $('hint').textContent = h; hintT = .35; } else if (hintT < 0 && $('hint').textContent) $('hint').textContent = '';
  }

  function events() {
    for (const e of S.ev) {
      snd.ev(e, S); const k = ec(S.el);
      switch (e.t) {
        case 'gate': gfx.shake += .12; pop('+7% blast', '#3dffc0'); break;
        case 'impact': gfx.flash = 1; gfx.shake = calm ? .2 : 1.1; slow = .42; slowTo = .12; vib(120); { const n = gfx.low ? 90 : 200; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = 20 + Math.random() * 40, v = 60 + Math.random() * 190; gfx.chunk(e.x + Math.cos(a) * r, e.y + 4, e.z + Math.sin(a) * r, Math.cos(a) * v, 50 + Math.random() * 130, Math.sin(a) * v, 1.2 + Math.random() * Math.random() * 7, i % 3 ? gfx.dust[e.el] : ECOL[e.el], i % 3 ? 0 : 1.2, e.y - 6, 1.6 + Math.random()); } for (let i = 0; i < 70; i++) { const a = Math.random() * 6.28, v = 60 + Math.random() * 170; gfx.part(e.x, e.y + 8, e.z, Math.cos(a) * v, 30 + Math.random() * 120, Math.sin(a) * v, 14, 90, i % 2 ? gfx.dust[e.el] : { x: .9, y: .32, z: .08 }, i % 2 ? 1 : 1.6, i % 2 ? 0 : .8, 1.4 + Math.random(), 10, .9); } } gfx.ring(e.x, e.z, 420, 1.7, { x: 1, y: .7, z: .4 }, 3, 6); gfx.ring(e.x, e.z, 300, 1.2, ECOL[e.el], 3, 14); break;
        case 'surf': gfx.flash = .35; big(ELEMENTS[S.el].wave, 'Keep smashing to keep it alive', k); break;
        case 'smash': gfx.smashFx(e, S); if (e.h > 60) gfx.shake = Math.min(.55, gfx.shake + .07); break;
        case 'perfect': gfx.ring(S.x, S.z, 130, .7, ECOL[S.el], 2.6, 4); gfx.shake += .22; slow = .12; slowTo = .45; pop((e.n > 1 ? 'Perfect x' + e.n : 'Perfect') + '  +' + fmt(e.p), k); vib(18); save.perf++; break;
        case 'slam': gfx.ring(S.x, S.z, e.R * 1.5, .6, { x: 1, y: .85, z: .6 }, 2.4, 4); gfx.shake = Math.min(1, gfx.shake + .45); if (e.n > 2) pop('Slam: ' + e.n + ' smashed', k); vib(30); break;
        case 'landed': if (e.vy < -60) gfx.shake = Math.min(.7, gfx.shake + .2); break;
        case 'spin': pop((e.n > 1 ? e.n + ' spins' : 'Full spin') + '  +' + fmt(e.p), '#ffd84a'); break;
        case 'shave': pop('Close shave  +' + fmt(e.p), '#ff5a6a'); gfx.shake += .15; break;
        case 'hit': gfx.hide(e.x, e.z); gfx.shake = 1; gfx.flash = .3; pop('Obsidian! Steer around the red spikes', '#ff2d4a'); vib(90); for (let i = 0; i < 24; i++) { const a = Math.random() * 6.28; gfx.chunk(e.x, e.y + Math.random() * e.h, e.z, S.fx * 80 + Math.cos(a) * 60, 30 + Math.random() * 70, S.fz * 80 + Math.sin(a) * 60, 2 + Math.random() * 6, i % 3 ? { x: .01, y: .008, z: .012 } : { x: 1, y: .02, z: .05 }, i % 3 ? 0 : 1.4, e.y, 1.6); } break;
        case 'core': case 'fusion': {
          gfx.fillCores(S.x, S.z); gfx.flash = .38; gfx.shake = Math.min(1.1, gfx.shake + .7); slow = .34; slowTo = .22; vib(60); const q = ECOL[e.e]; gfx.ring(e.x, e.z, 360, 1.2, q, 3.2, 8); gfx.ring(e.x, e.z, 210, .8, { x: 1, y: 1, z: 1 }, 1.6, 20);
          for (let i = 0; i < 46; i++) { const a = Math.random() * 6.28, v = 50 + Math.random() * 170; gfx.part(e.x, e.y, e.z, S.fx * S.v * .8 + Math.cos(a) * v, (Math.random() - .2) * 150, S.fz * S.v * .8 + Math.sin(a) * v, 5 + Math.random() * 5, 1, i % 2 || e.from === undefined ? q : ECOL[e.from], 3, 1, .8 + Math.random() * .7, 40, .9); }
          if (e.t === 'fusion') { big(e.name, { launch: 'Launch!', reach: 'Your wave is wider', score: 'Double points' }[e.kind] + '  +' + fmt(e.p), ec(e.e)); if (e.kind === 'launch') for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28; gfx.part(S.x + Math.cos(a) * 14, S.y + 4, S.z + Math.sin(a) * 14, S.fx * S.v * .7 + Math.cos(a) * 40, 40 + Math.random() * 110, S.fz * S.v * .7 + Math.sin(a) * 40, 12, 58, { x: .8, y: .92, z: 1 }, 1.1, 0, 1.2 + Math.random() * .7, -10, .8); } }
          else big('Core cracked', '+' + fmt(e.p), ec(e.e)); break; }
        case 'overload': gfx.flash = .5; gfx.shake = 1; slow = .3; slowTo = .3; big('OVERLOAD', 'Unstoppable, double points', '#ffc43a'); gfx.ring(S.x, S.z, 400, 1.2, { x: 1, y: .75, z: .25 }, 3.4, 8); vib(140); break;
        case 'convert': pop(ELEMENTS[e.e].wave, ec(e.e)); break;
        case 'land': if (S.st > 2) pop('Entering ' + ELEMENTS[e.b].land.toLowerCase(), ec(e.b)); break;
        case 'dying': slow = .5; slowTo = .35; big('Wave lost', '', '#ff5a36'); break;
        case 'over': finish(); break;
      }
    }
    S.ev.length = 0;
  }
  const vib = ms => { if (touch && !calm && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { } };

  /* ---------- flow ---------- */
  const about = on => { $('about').hidden = !on; (on ? $('hc') : $('hw')).focus({ preventScroll: true }); if (on) $('about').scrollTop = 0; };
  function drop() { if (st !== 'title') return; snd.init(); snd.ev({ t: 'click' }, S); st = 'zoom'; zoom = 0; $('title').classList.add('out'); $('tags').replaceChildren(); labels = []; if (document.activeElement) document.activeElement.blur(); }
  function begin() {
    snd.init(); absorb(); S.start((Math.random() * 4294967295) >>> 0); S.ev.length = 0; gfx.trailCol = save.board ? new THREE.Vector3(...lin(BOARDS[save.board])) : null; gfx.startRun(S); gfx.flash = 1; tscale = 1; slow = 0; lastMult = lastBars = lastEl = shown = -1;
    st = 'play'; $('title').hidden = true; $('end').hidden = true; $('pz').hidden = true; $('hud').hidden = false; $('btns').hidden = false; $('bp').hidden = false; $('big').replaceChildren(); $('pops').replaceChildren(); $('tags').replaceChildren(); labels = []; c.style.cursor = touch ? '' : 'none';
  }
  /* Bake in scars from the last run and any that arrived from other riders */
  function absorb() { let ch = false; for (const q of queue.splice(0)) { world.addScar(q.p, clamp(q.e | 0, 0, 5)); ch = true; } if (ch || dirtyRun) { world.settle(); dirtyRun = false; } }
  let dirtyRun = false, dirtySeen = false, h1b = { bottom: 0, right: 0 };
  function title() { absorb(); st = 'title'; zoom = 0; const T = $('title'); T.hidden = false; T.classList.remove('out'); $('end').hidden = $('pz').hidden = true; $('hud').hidden = true; $('btns').hidden = false; $('bp').hidden = true; c.style.cursor = ''; gfx.flash = .4; if (S.path && S.path.length > 4 && dirtySeen) { const x = S.path[(S.path.length >> 2) * 2]; gfx.gspin = ((((x / WORLD) % 1) + 1) % 1 - .5) * Math.PI * 2 - Math.PI / 2 - .35; } info(); h1b = $('title').querySelector('h1').getBoundingClientRect(); }
  function pause(on) { if (on && st === 'play' && S.state !== 'over') { st = 'pause'; $('pz').hidden = false; c.style.cursor = ''; release(); } else if (!on && st === 'pause') { st = 'play'; $('pz').hidden = true; c.style.cursor = touch ? '' : 'none'; last = 0; } }

  function finish() {
    st = 'end'; endAt = performance.now() + 650; dirtyRun = dirtySeen = true; const s = S.stats, sc = s.score = Math.round(S.score), rec = sc > save.best; save.runs++; store.set('runs', save.runs); store.set('perf', save.perf);
    if (rec) { save.best = sc; store.set('best', sc); } if (sc > wbest) { wbest = sc; store.set('wbest.' + week, sc); }
    if (S.path.length >= 6) { mine.push({ s: sc, e: S.el, p: S.path.slice(0, 1600) }); mine.sort((a, b) => b.s - a.s); mine = mine.slice(0, 8); store.set('scars.' + week, mine); share(); }
    $('eh').textContent = rec && save.runs > 1 ? 'New best. The planet will remember this one.' : save.best > sc ? 'Best ' + fmt(save.best) : 'Your first scar on ' + world.name; $('es').textContent = fmt(sc);
    $('est').replaceChildren(...[['Scar length', (s.distance * 5 / 1000).toFixed(1) + ' km'], ['Smashed', fmt(s.smashes)], ['Perfect dives', s.perfects], ['Fusions', s.fusions], ['Longest flight', s.air.toFixed(1) + ' s'], ['Top combo', s.mult + 'x']].map(([a, b]) => { const d = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = a; v.textContent = b; d.append(t, v); return d; }));
    /* goals */
    let up = ''; const R = RANKS[Math.min(save.rank, RANKS.length - 1)]; if (save.rank < RANKS.length) { R[1].forEach((g, i) => { if (!save.done.includes(i) && s[g[1]] >= g[2]) save.done.push(i); }); }
    const show = [...save.done]; if (save.rank < RANKS.length && save.done.length === 3) { save.rank++; save.done = []; up = 'Rank up: ' + (RANKS[save.rank] ? RANKS[save.rank][0] : 'Legend') + '. New board colour unlocked.'; snd.ev({ t: 'rank' }, S); save.board = Math.min(BOARDS.length - 1, save.rank); store.set('board', save.board); }
    store.set('rank', save.rank); store.set('done', save.done);
    $('rk').textContent = up || (save.rank >= RANKS.length ? 'Legend. Every goal done.' : 'Rank: ' + R[0] + '. ' + ['Three goals', 'Two goals', 'One goal'][save.done.length] + ' to the next.'); $('goals').replaceChildren(...(save.rank >= RANKS.length && !up ? [] : R[1]).map((g, i) => { const l = document.createElement('li'); l.textContent = g[0]; if (show.includes(i)) l.className = 'ok'; return l; }));
    setTimeout(() => { if (st === 'end') { $('hud').hidden = true; $('end').hidden = false; $('bp').hidden = true; c.style.cursor = ''; } }, 420);
  }

  function info() {
    $('pname').textContent = 'Planet ' + world.name; const n = mine.length + pilots.reduce((a, p) => a + p.runs.length, 0);
    $('pinfo').textContent = (n ? n + (n === 1 ? ' scar' : ' scars') + ' so far. ' : 'Not a scratch on it yet. ') + 'New world in ' + left + (left === 1 ? ' day.' : ' days.'); $('nn').hidden = !db;
    const all = pilots.map(p => ({ n: p.n, b: p.best })); if (wbest) all.push({ n: save.name, b: wbest }); all.sort((a, b) => b.b - a.b);
    $('top').replaceChildren(...all.slice(0, 5).map(p => { const l = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'); a.textContent = p.n; b.textContent = fmt(p.b); l.append(a, b); return l; }));
    $('boards').replaceChildren(...BOARDS.map((b, i) => { const q = document.createElement('button'), d = document.createElement('i'); q.type = 'button'; d.style.setProperty('--c', b || 'conic-gradient(#5dff9b,#25d5ff,#ff6fd0,#ff6a1f,#8f8bff,#5dff9b)'); if (!b) d.style.background = 'conic-gradient(#5dff9b,#25d5ff,#ff6fd0,#ff6a1f,#8f8bff,#5dff9b)'; q.append(d); q.disabled = i > save.rank; q.setAttribute('aria-pressed', save.board === i); q.setAttribute('aria-label', i > save.rank ? 'Locked, reach rank ' + ((RANKS[i] || ['Legend'])[0]) : i ? 'Board colour ' + i : 'Board matches the wave'); q.title = q.getAttribute('aria-label'); q.onclick = () => { save.board = i; store.set('board', i); snd.init(); snd.ev({ t: 'click' }, S); info(); }; return q; }).filter((_, i) => i <= save.rank + 1));
    /* name tags on the globe */
    const tags = []; if (mine[0]) tags.push({ n: save.name, s: mine[0].s, p: mine[0].p, e: mine[0].e }); for (const p of pilots.slice(0, 4)) if (p.runs[0]) tags.push({ n: p.n, s: p.runs[0].s, p: p.runs[0].p, e: p.runs[0].e });
    labels = tags.map(t => { const d = document.createElement('div'); d.className = 'tag'; d.textContent = t.n + ' ' + fmt(t.s); d.style.setProperty('--c', ec(clamp(t.e | 0, 0, 5))); return { d, x: t.p[0], z: t.p[1] }; }); $('tags').replaceChildren(...labels.map(l => l.d));
  }
  function tagPos() { for (const l of labels) { const p = gfx.globePoint(l.x, l.z); l.d.style.opacity = p.y < h1b.bottom + 12 && p.x < h1b.right ? 0 : clamp(p.v * 5 - .5, 0, 1); l.d.style.transform = `translate(${(p.x + 16).toFixed(1)}px,${(p.y - 10).toFixed(1)}px)`; } }

  /* ---------- scars shared between everyone who opens the page ---------- */
  const num = v => typeof v === 'number' && isFinite(v);
  async function connect() {
    if (!window.claude || typeof window.claude.use !== 'function') return; try {
      db = await window.claude.use('db'); if (!db) return; const q = await db.collection('world-' + week).orderBy('best', 'desc').limit(30).get(); let room = 40;
      for (const d of q.docs) { if (d.id === save.id) continue; const v = d.data() || {}; if (!num(v.best) || !Array.isArray(v.runs)) continue; const runs = v.runs.filter(r => r && num(r.s) && num(r.e) && Array.isArray(r.p) && r.p.length >= 4 && r.p.length <= 1600 && r.p.every(num)).slice(0, 3); pilots.push({ n: String(v.n || 'Rider').slice(0, 14), best: v.best, runs }); for (const r of runs) if (room-- > 0) queue.push(r); }
      if (st === 'title') { absorb(); info(); } if (mine.length) share();
    } catch (e) { db = null; }
  }
  let writing = false, again = false;
  async function share() { if (!db || !mine.length) return; if (writing) { again = true; return; } writing = true; try { await db.doc('world-' + week + '/' + save.id).set({ n: save.name, best: wbest, runs: mine.slice(0, 3).map(r => ({ s: r.s, e: r.e, p: r.p })) }); } catch (e) { db = null; } writing = false; if (again) { again = false; share(); } }

  /* ---------- main loop ---------- */
  let last = 0, sdt = 1 / 60, avg = 1 / 60, seen = 0, lastRes = 0, was = 0, stuck = 0;
  function advance(dt) { // real seconds
    if (st === 'play') {
      if (slow > 0) { slow -= dt; tscale += (slowTo - tscale) * Math.min(1, dt * 30); } else tscale += (1 - tscale) * Math.min(1, dt * 7);
      read(); const d = dt * tscale, n = Math.max(1, Math.ceil(d * 100)); for (let i = 0; i < n; i++) S.step(d / n, inp); events(); return d;
    }
    if (st === 'end') { S.st += dt; gfx.U.uHot.value = Math.max(.72, gfx.U.uHot.value - dt * .05); return dt; }
    return 0;
  }
  function paint(d, dt) {
    if (st === 'title' || st === 'zoom') { if (st === 'zoom') { zoom = Math.min(1, zoom + dt / 1.25); } gfx.title(dt, zoom); if (st === 'title') tagPos(); if (st === 'zoom' && zoom >= 1) begin(); }
    else if (st === 'play' || st === 'end') { gfx.frame(S, d, st); if (st === 'play') hud(dt); }
  }
  function tick(t) {
    requestAnimationFrame(tick); const raw = last ? (t - last) / 1000 : 1 / 60; last = t; sdt += (clamp(raw, .001, .05) - sdt) * .25; const dt = sdt;
    if (st === 'load') return; const d = advance(dt); paint(d, dt); snd.update(S, st === 'end' ? 'play' : st);
    /* keep it smooth: step quality down if this machine falls behind, and undo it if that did not help */
    if (st === 'play' && raw < .25 && document.hasFocus()) {
      avg += (raw - avg) * .05; seen++; const set = q => { gfx.q = clamp(q, 0, 7); lastRes = t; seen = 0; fit(); };
      if (seen === 60 && was) { if (avg > was * .95 && ++stuck > 1) { stuck = -1; was = 0; set(gfx.q - 2); } else was = 0; }
      if (stuck >= 0 && seen > 60 && t - lastRes > 1200 && avg > .0198 && gfx.q < 7) { was = avg; set(gfx.q + 1); }
    }
  }
  const fit = () => gfx.size(innerWidth, innerHeight);

  async function boot() {
    const bar = v => { $('ldb').style.transform = `scaleX(${v})`; return new Promise(r => setTimeout(r)); };
    if (!window.THREE) throw new Error('lib'); await bar(.04); const low = touch || (navigator.hardwareConcurrency || 8) <= 4;
    gfx = new Gfx(c, low); gfx.motion = calm ? 0 : 1; world = new World(week * 7919 + 13); await world.build(v => bar(.05 + v * .75));
    for (const r of mine) if (r && Array.isArray(r.p)) world.addScar(r.p, clamp(r.e | 0, 0, 5)); world.settle(); world.full = false; await bar(.86);
    gfx.setWorld(world); S = new Sim(world); S.start(1); S.ev.length = 0; fit(); await bar(.92); gfx.startRun(S); gfx.warm(S); await bar(.97); gfx.frame(S, 0, 'play'); gfx.tuned = gfx.tune(innerWidth, innerHeight); gfx.title(0, 0); await bar(1);
    $('how').innerHTML = (touch ? [['Hold', 'dive down slopes for speed'], ['Let go', 'fly off the crests'], ['Slide', 'steer while you hold'], ['Left side', 'steer without diving']] : [['Hold click or Space', 'dive down slopes for speed'], ['Let go', 'fly off the crests'], ['Mouse or A, D', 'steer, and aim for the light beams']]).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
    $('nm').value = save.name; $('nm').addEventListener('input', () => { save.name = $('nm').value.trim().slice(0, 14) || 'Rider'; store.set('name', save.name); }); $('nm').addEventListener('change', () => { info(); share(); });
    $('go').onclick = drop; $('hw').onclick = () => about(true); $('hc').onclick = () => about(false); $('again').onclick = () => { if (performance.now() > endAt) begin(); }; $('home').onclick = title; $('quit').onclick = () => { dirtyRun = true; title(); }; $('res').onclick = () => { snd.init(); pause(false); }; $('bp').onclick = () => pause(true); $('bm').onclick = mute; icon();
    addEventListener('resize', fit); c.addEventListener('webglcontextlost', e => { e.preventDefault(); $('ld').hidden = false; $('ld').style.opacity = 1; $('ldt').textContent = 'The graphics chip dropped out. Reload the page to ride again.'; st = 'load'; });
    title(); $('ld').style.pointerEvents = 'none'; $('ld').style.opacity = 0; setTimeout(() => { if (st !== 'load') $('ld').hidden = true; }, 500); connect();
    if (DEV) window.__sky = { get S() { return S; }, gfx, world, inp, get st() { return st; }, begin, title, drop, advance, paint, hud, setInput(f) { read = f; }, save, snd };
    else requestAnimationFrame(tick);
  }
  boot().catch(e => {
    console.error(e); const gl = /webgl/i.test(e.message);
    if (!gl) { $('ld').hidden = false; $('ldt').textContent = 'Skyscar could not start here. Reload the page to try again.'; return; }
    /* No 3D graphics here: show what the game is instead of a dead end */
    $('ld').hidden = true; $('about').hidden = false; $('hc').hidden = true; $('nogl').hidden = false;
    $('nogl').textContent = 'This browser cannot show 3D graphics, so the game cannot run here. Turn on hardware acceleration, or open this page in a current Chrome, Edge, Firefox or Safari.';
  });
}
