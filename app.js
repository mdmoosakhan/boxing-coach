import { Analyzer, WORKOUTS, liveWorkout, comboText, judgeCombo, FAULTS, PRAISE, NAMES } from './core.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('bc.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('bc.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
};
const settings = Object.assign({ mode: 'shadow', stance: 'orthodox', names: '1', voice: '1', rate: '1', cam: '1', model: 'lite' }, store.get('settings', {}));
const live = Object.assign({ rounds: '3', work: '180', rest: '60', level: 'easy', focus: 'all' }, store.get('live', {}));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const fmt = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------- sound and voice ----------------
let ac = null;
function audio() {
  try {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
  } catch (e) { ac = null; }
  return ac;
}
function tone(freq, start, dur, vol, type) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + start;
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
}
function bell(n) { for (let i = 0; i < n; i++) { tone(880, i * 0.45, 1.4, 0.4); tone(1325, i * 0.45, 1.1, 0.18); tone(2210, i * 0.45, 0.6, 0.08); } }
function sticks() { for (let i = 0; i < 3; i++) tone(2600, i * 0.18, 0.05, 0.5, 'square'); }
function beep(f) { tone(f || 1000, 0, 0.15, 0.3); }

let voice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  voice = vs.find(v => /^en[-_]US/i.test(v.lang) && /Samantha|Aaron|Nicky|Alex/i.test(v.name)) ||
    vs.find(v => /^en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speaking() { return 'speechSynthesis' in window && speechSynthesis.speaking; }
function say(text, urgent) {
  if (settings.voice !== '1' || !('speechSynthesis' in window)) return false;
  if (urgent) speechSynthesis.cancel(); else if (speechSynthesis.speaking) return false;
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = 'en-US'; u.rate = +settings.rate;
  speechSynthesis.speak(u);
  return true;
}

// ---------------- pose tracker ----------------
let tracker = null, trackerModel = null;
async function fetchBytes(url, onp) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Could not load ' + url);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !r.body.getReader) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length; onp(got, total);
  }
  const out = new Uint8Array(got); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function loadTracker(onMsg) {
  if (tracker && trackerModel === settings.model) return tracker;
  onMsg('Loading the tracker…');
  const vision = await import('./vendor/vision_bundle.mjs');
  const fs = await vision.FilesetResolver.forVisionTasks(new URL('./vendor/wasm', location.href).href);
  const file = settings.model === 'full' ? 'pose_landmarker_full.task' : 'pose_landmarker_lite.task';
  const bytes = await fetchBytes('./models/' + file, (g, t) =>
    onMsg('Loading the pose model… ' + (g / 1048576).toFixed(1) + (t ? ' of ' + (t / 1048576).toFixed(1) : '') + ' MB'));
  onMsg('Starting the tracker…');
  const make = delegate => vision.PoseLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetBuffer: bytes, delegate }, runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
  });
  let lm = null, gpu = true;
  try { lm = await make('GPU'); } catch (e) { gpu = false; lm = await make('CPU'); }
  tracker = { lm, gpu, make, ts: 0 };
  trackerModel = settings.model;
  return tracker;
}
function detect(video, now) {
  const t = Math.max(now, tracker.ts + 1); tracker.ts = t;
  try { return tracker.lm.detectForVideo(video, t); }
  catch (e) {
    if (tracker.gpu) { // some iOS versions fail on the GPU path: fall back to CPU once
      tracker.gpu = false;
      tracker.make('CPU').then(lm => { tracker.lm = lm; }).catch(() => {});
    }
    return null;
  }
}

// ---------------- camera ----------------
let stream = null;
async function startCamera(video) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocam');
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } });
  video.srcObject = stream;
  await video.play();
}
function stopCamera() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }

let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } }
document.addEventListener('visibilitychange', () => { if (S && document.visibilityState === 'visible') keepAwake(); });

// ---------------- drawing ----------------
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
function draw(cv, video, lms, an) {
  const w = video.videoWidth || 640, h = video.videoHeight || 480;
  if (cv.width !== w) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, w, h);
  if (!lms) return;
  const lead = settings.stance === 'southpaw' ? 'r' : 'l';
  const col = i => {
    if ([11, 13, 15].includes(i)) return an && an.arms.l.state ? '#ffffff' : (lead === 'l' ? '#6b8cff' : '#ff4d5e');
    if ([12, 14, 16].includes(i)) return an && an.arms.r.state ? '#ffffff' : (lead === 'r' ? '#6b8cff' : '#ff4d5e');
    return 'rgba(255,255,255,.55)';
  };
  g.lineCap = 'round';
  for (const [a, b] of BONES) {
    const p = lms[a], q = lms[b];
    if ((p.visibility || 0) < 0.4 || (q.visibility || 0) < 0.4) continue;
    g.strokeStyle = col(b); g.lineWidth = Math.max(4, w / 110);
    g.beginPath(); g.moveTo(p.x * w, p.y * h); g.lineTo(q.x * w, q.y * h); g.stroke();
  }
  for (const i of [0, 15, 16]) {
    const p = lms[i]; if ((p.visibility || 0) < 0.4) continue;
    g.fillStyle = i ? col(i) : '#ffffff';
    g.beginPath(); g.arc(p.x * w, p.y * h, Math.max(7, w / 60), 0, 7); g.fill();
  }
}

// ---------------- session ----------------
let S = null; // current session

function newRound(n) {
  return { n, punches: 0, by: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }, slips: 0, rolls: 0, combos: 0, hits: 0, guard: null, faults: {}, burn: 0 };
}

async function startSession(plan, check) {
  audio();
  say(check ? 'Camera check.' : 'Let\'s get to work.', true);
  keepAwake();
  $('#home').hidden = true; $('#summary').hidden = true; $('#run').hidden = false;
  window.scrollTo(0, 0);
  const video = $('#cam'), cv = $('#ov');
  S = { plan, check, phases: [], pi: -1, paused: false, rounds: [], cur: null, events: [], recent: [], exp: null,
    nextCall: 0, an: new Analyzer(settings.stance), cam: false, fps: 0, frames: 0, fpsT: performance.now(),
    lastTip: 0, tipBy: {}, lastPraise: 0, missRow: 0, lastCombo: '', stats: {}, tempoScale: 1, last8: [],
    lastPace: 0, lastHeadCheck: 0, ended: false, startedAt: new Date(), lastLms: null };
  $('#checks').hidden = !check; $('#rCall').textContent = ''; $('#rNote').textContent = ''; $('#rTip').textContent = '';
  $('#rSeen').innerHTML = ''; $('#sPunch').textContent = '0'; $('#sCombo').textContent = '–'; $('#sGuard').textContent = '–';
  $('#pauseBtn').hidden = !!check; $('#endBtn').textContent = check ? 'Done' : 'End';
  $('#rRound').textContent = check ? 'Camera check' : plan.name;
  $('#rTime').textContent = check ? '' : fmt(plan.work);
  $('#rPhase').textContent = '';
  const msg = $('#stageMsg'); msg.textContent = '';
  const mySession = S;

  if (settings.cam === '1' || check) {
    msg.textContent = 'Starting the camera…';
    try {
      await startCamera(video);
      if (mySession !== S) { stopCamera(); return; }
      await loadTracker(m => { msg.textContent = m; });
      if (mySession !== S) return;
      msg.textContent = '';
      S.cam = true;
      requestAnimationFrame(loop);
    } catch (e) {
      stopCamera();
      msg.textContent = e && e.message === 'nocam'
        ? 'The camera isn\'t available on this page, so the coach will call combos and time your rounds without watching. Open the hosted version on your iPhone to use the camera.'
        : 'Camera coaching couldn\'t start (' + (e && e.name === 'NotAllowedError' ? 'camera permission was refused' : 'the tracker didn\'t load') + '). Carrying on with calls and timing only.';
      if (check) { $('#rCall').textContent = 'No camera'; return; }
    }
  } else msg.textContent = 'Camera coaching is off. Follow the calls.';
  if (mySession !== S) return;

  if (check) { S.phases = [{ kind: 'check', dur: 1e9 }]; }
  else {
    S.phases.push({ kind: 'ready', dur: 10 });
    for (let r = 1; r <= plan.rounds; r++) {
      S.phases.push({ kind: 'work', round: r, dur: plan.work });
      if (r < plan.rounds) S.phases.push({ kind: 'rest', round: r, dur: plan.rest });
    }
  }
  nextPhase();
  S.timer = setInterval(tick, 100);
}

function nextPhase() {
  S.pi++;
  const ph = S.phases[S.pi];
  if (!ph) return finish(true);
  const now = performance.now();
  ph.end = now + ph.dur * 1000; ph.start = now; ph.flags = {};
  if (ph.kind === 'ready') {
    $('#rRound').textContent = S.plan.name; $('#rPhase').textContent = 'Get ready';
    $('#rCall').textContent = 'Stance up';
    $('#rNote').className = ''; $('#rNote').textContent = settings.mode === 'bag' ? 'Phone to the side of the bag' : 'Face the phone, hands up';
    say('Get in your stance. Hands up. We start in ten seconds.');
  } else if (ph.kind === 'work') {
    S.cur = newRound(ph.round); S.rounds.push(S.cur);
    S.an.frames = 0; S.an.guardFrames = 0;
    $('#rRound').textContent = 'Round ' + ph.round + ' of ' + S.plan.rounds; $('#rPhase').textContent = 'Work';
    $('#rCall').textContent = 'Box!'; $('#rNote').textContent = ''; $('#rTip').textContent = '';
    bell(1);
    S.nextCall = now + 2500; S.exp = null;
    updateChips();
  } else if (ph.kind === 'rest') {
    finishRound();
    $('#rPhase').textContent = 'Rest'; $('#rCall').textContent = 'Rest';
    bell(2);
    setTimeout(() => restTalk(ph.round), 1600);
  } else if (ph.kind === 'check') {
    $('#rPhase').textContent = '';
    $('#rCall').textContent = 'Throw a few punches';
    $('#rNote').className = ''; $('#rNote').textContent = 'I\'ll name what I see';
  }
}

function finishRound() {
  if (S.exp) evaluate();
  if (S.cur && S.cam) S.cur.guard = S.an.guardPct();
}

function topFault(r) {
  const keys = Object.keys(r.faults).sort((a, b) => r.faults[b] - r.faults[a]);
  return keys[0] || null;
}

function restTalk(n) {
  if (!S || S.ended) return;
  const r = S.rounds[n - 1]; if (!r) return;
  let text = 'Round ' + n + ' done. ';
  if (S.cam) {
    text += r.punches + ' punches. ';
    if (r.combos) text += r.hits + ' of ' + r.combos + ' combos. ';
    if (r.guard != null) text += 'Guard up ' + r.guard + ' percent. ';
    const f = topFault(r);
    if (f) { text += FAULTS[f].tip[0]; $('#rTip').textContent = 'Next round: ' + FAULTS[f].tip[0]; }
    else { text += 'Clean round. Keep it up.'; $('#rTip').textContent = 'Clean round. Keep it up.'; }
  } else text += 'Breathe, shake your arms out.';
  $('#rNote').className = ''; $('#rNote').textContent = 'Breathe. Shake your arms out.';
  say(text, true);
}

function tick() {
  if (!S || S.paused || S.ended) return;
  const now = performance.now(), ph = S.phases[S.pi];
  if (!ph) return;
  const left = (ph.end - now) / 1000;
  if (ph.kind !== 'check') $('#rTime').textContent = fmt(left);
  if (ph.kind === 'ready') {
    for (const k of [3, 2, 1]) if (left <= k && !ph.flags['c' + k]) { ph.flags['c' + k] = 1; beep(900); $('#rCall').textContent = String(k); }
  }
  if (ph.kind === 'rest') {
    if (left <= 10 && !ph.flags.ten) { ph.flags.ten = 1; say('Ten seconds. Get ready.', true); $('#rCall').textContent = 'Get ready'; }
    for (const k of [3, 2, 1]) if (left <= k && !ph.flags['c' + k]) { ph.flags['c' + k] = 1; beep(900); }
  }
  if (ph.kind === 'work') workTick(ph, now, left);
  if (left <= 0) nextPhase();
}

function workTick(ph, now, left) {
  const plan = S.plan;
  if (S.exp && now >= S.exp.end) evaluate();
  if (left <= 10 && !ph.flags.ten) { ph.flags.ten = 1; sticks(); $('#rPhase').textContent = '10 seconds'; }
  const burn = plan.burn && left <= plan.burn;
  if (burn && !ph.flags.burn) {
    ph.flags.burn = 1; if (S.exp) evaluate();
    $('#rCall').textContent = 'All out!'; $('#rNote').className = ''; $('#rNote').textContent = 'Straight punches, fast';
    say('Last ' + plan.burn + ' seconds. All out. Straight punches!', true);
  }
  if (!burn && now >= S.nextCall && !S.exp && left > 2.5) callCombo(now);
  if (S.cam && !burn) {
    if (now - ph.start > 25000 && now - S.lastPace > 30000) {
      const recent = S.events.filter(e => e.type === 'punch' && now - e.t < 20000).length;
      if (recent < 6) { S.lastPace = now; fault('pace', now); }
    }
    if (now - S.lastHeadCheck > 1000) {
      S.lastHeadCheck = now;
      if (settings.mode === 'shadow' && S.an.headStill() && now - ph.start > 20000) fault('head', now);
    }
  }
}

function chooseCombo() {
  const plan = S.plan;
  let pool = plan.calls.filter(c => c !== S.lastCombo);
  if (!pool.length) pool = plan.calls;
  if (plan.adaptive && S.cam) {
    const wts = pool.map(c => { const s = S.stats[c]; return 1 + (s ? Math.min(3, (s.n - s.ok) * 1.2) : 0.5); });
    let r = Math.random() * wts.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { r -= wts[i]; if (r <= 0) return pool[i]; }
  }
  return pick(pool);
}

function callCombo(now) {
  const c = chooseCombo(); S.lastCombo = c;
  const names = settings.names === '1';
  $('#rCall').textContent = names ? comboText(c, true) : c.replace(/-/g, ' - ');
  $('#rNote').className = ''; $('#rNote').textContent = '';
  say(comboText(c, names), true);
  const n = c.split('-').length;
  if (S.cam) S.exp = { combo: c, start: now + 150, end: now + 1600 + n * 750, seen: [] };
  const [a, b] = S.plan.tempo;
  S.nextCall = now + Math.max(rand(a, b) * 1000 * S.tempoScale, 1900 + n * 750);
}

function evaluate() {
  const e = S.exp; S.exp = null;
  if (!e || !S.cur) return;
  const names = settings.names === '1';
  const j = judgeCombo(e.combo, e.seen, names);
  S.cur.combos++; if (j.ok) S.cur.hits++;
  const st = S.stats[e.combo] || (S.stats[e.combo] = { n: 0, ok: 0 }); st.n++; if (j.ok) st.ok++;
  S.last8.push(j.ok ? 1 : 0); if (S.last8.length > 8) S.last8.shift();
  const note = $('#rNote'), now = performance.now();
  if (j.ok) {
    note.className = 'ok'; note.textContent = '✓ ' + comboText(e.combo, names);
    S.missRow = 0;
    if (now - S.lastPraise > 15000 && Math.random() < 0.4 && !speaking()) { S.lastPraise = now; say(pick(PRAISE)); }
  } else {
    note.className = 'bad'; note.textContent = j.note;
    S.missRow = e.seen.length ? 0 : S.missRow + 1;
    if (S.missRow === 3) say('I can\'t see your punches well. Check the camera angle.');
  }
  if (S.plan.adaptive && S.last8.length === 8) {
    const acc = S.last8.reduce((a, b) => a + b, 0) / 8;
    if (acc >= 0.8 && S.tempoScale > 0.7) { S.tempoScale *= 0.92; S.last8 = []; }
    else if (acc <= 0.35 && S.tempoScale < 1.3) { S.tempoScale *= 1.1; S.last8 = []; }
  }
  updateChips();
}

function fault(key, now) {
  if (!S.cur) return;
  S.cur.faults[key] = (S.cur.faults[key] || 0) + 1;
  const last = S.tipBy[key] || 0;
  if (now - last < 20000 || now - S.lastTip < 7000) return;
  if (S.nextCall - now < 1500 && !S.exp) return; // a call is about to be spoken
  const tip = pick(FAULTS[key].tip);
  if (say(tip)) { S.tipBy[key] = now; S.lastTip = now; }
  $('#rTip').textContent = tip;
}

function onEvents(evs, now) {
  const ph = S.phases[S.pi];
  const working = ph && ph.kind === 'work';
  for (const e of evs) {
    if (e.type === 'fault') { if (working) fault(e.key, now); continue; }
    S.recent.unshift(NAMES[e.code]); if (S.recent.length > 6) S.recent.pop();
    if (ph && ph.kind === 'check') {
      $('#rCall').textContent = NAMES[e.code];
    }
    if (!working) continue;
    S.events.push(Object.assign({}, e, { t: now }));
    if (S.events.length > 400) S.events.shift();
    if (e.type === 'punch') {
      S.cur.punches++; S.cur.by[e.code]++;
      if (S.plan.burn && (ph.end - now) / 1000 <= S.plan.burn) S.cur.burn++;
    } else if (e.type === 'slip') S.cur.slips++; else if (e.type === 'roll') S.cur.rolls++;
    if (S.exp && e.t >= S.exp.start - 250 && e.t <= S.exp.end) S.exp.seen.push(e.code);
  }
  if (evs.some(e => e.type !== 'fault')) {
    $('#rSeen').innerHTML = S.recent.map(n => '<span>' + esc(n) + '</span>').join('');
    updateChips();
  }
}

function updateChips() {
  const r = S.cur; if (!r) return;
  $('#sPunch').textContent = r.punches;
  $('#sCombo').textContent = r.combos ? r.hits + '/' + r.combos : '–';
  const gp = S.cam ? S.an.guardPct() : null;
  $('#sGuard').textContent = gp == null ? '–' : gp + '%';
}

function checkList(lms, video) {
  const v = i => (lms[i].visibility || 0);
  const upper = [11, 12, 13, 14, 15, 16].every(i => v(i) > 0.6);
  const hips = v(23) > 0.5 && v(24) > 0.5;
  const feet = v(27) > 0.5 && v(28) > 0.5;
  const sw = Math.abs(lms[11].x - lms[12].x);
  const dist = sw < 0.1 ? 'Too far: step closer' : sw > 0.4 ? 'Too close: step back' : 'Distance is good';
  const items = [
    [upper, upper ? 'Head, arms and hands in view' : 'Get your head, both arms and hands in view'],
    [hips, hips ? 'Hips in view' : 'Hips not in view: step back or tilt the phone'],
    [sw >= 0.1 && sw <= 0.4, dist],
    [feet, feet ? 'Feet in view (stance tips on)' : 'Feet not in view (fine, stance tips off)'],
    [S.fps >= 12, 'Tracking at ' + S.fps + ' frames a second' + (S.fps < 12 ? ': try Fast tracking in settings' : '')]
  ];
  $('#checks').innerHTML = items.map(([ok, t]) => '<li class="' + (ok ? 'ok' : '') + '">' + esc(t) + '</li>').join('');
}

function loop() {
  if (!S || S.ended || !S.cam) return;
  const video = $('#cam');
  const now = performance.now();
  if (!S.paused && video.readyState >= 2 && video.currentTime !== S.lastVT) {
    S.lastVT = video.currentTime;
    const res = detect(video, now);
    if (res) {
      S.frames++;
      if (now - S.fpsT >= 1000) { S.fps = S.frames; S.frames = 0; S.fpsT = now; }
      const lms = res.landmarks && res.landmarks[0], world = res.worldLandmarks && res.worldLandmarks[0];
      if (lms && world) {
        const evs = S.an.frame(world, lms, now);
        if (evs.length) onEvents(evs, now);
        draw($('#ov'), video, lms, S.an);
        $('#stageMsg').textContent = '';
        if (S.check) checkList(lms, video);
      } else {
        draw($('#ov'), video, null);
        $('#stageMsg').textContent = 'Step into view';
      }
    }
  }
  requestAnimationFrame(loop);
}

function finish(complete) {
  if (!S || S.ended) return;
  const ph = S.phases[S.pi];
  if (ph && ph.kind === 'work') finishRound();
  S.ended = true; clearInterval(S.timer);
  stopCamera();
  if (wake) { try { wake.release(); } catch (e) { /* ignore */ } wake = null; }
  const done = S;
  S = null;
  if (done.check || !done.rounds.length) { if (!done.check && 'speechSynthesis' in window) speechSynthesis.cancel(); goHome(); return; }
  if (complete) { bell(3); say('Workout done. Great work.', true); }
  else if ('speechSynthesis' in window) speechSynthesis.cancel();
  showSummary(done, complete);
}

// ---------------- summary and history ----------------
function showSummary(s, complete) {
  const R = s.rounds;
  const tot = k => R.reduce((a, r) => a + r[k], 0);
  const punches = tot('punches'), combos = tot('combos'), hits = tot('hits');
  const gs = R.map(r => r.guard).filter(g => g != null);
  const guard = gs.length ? Math.round(gs.reduce((a, b) => a + b, 0) / gs.length) : null;
  const mins = Math.round((Date.now() - s.startedAt.getTime()) / 60000);
  $('#smTitle').textContent = complete ? 'Workout done' : 'Session ended';
  $('#smSub').textContent = s.plan.name + ' · ' + R.length + ' of ' + s.plan.rounds + ' rounds · ' + mins + ' min';
  const k = [['Punches', s.cam ? punches : '–'], ['Combos landed', s.cam && combos ? Math.round(100 * hits / combos) + '%' : '–'],
    ['Guard up', guard != null ? guard + '%' : '–'], ['Slips and rolls', s.cam ? tot('slips') + tot('rolls') : '–']];
  $('#smKpis').innerHTML = k.map(([l, v]) => '<div class="kpi"><b>' + esc(v) + '</b>' + esc(l) + '</div>').join('');
  const by = {}; for (const c of ['1', '2', '3', '4', '5', '6']) by[c] = R.reduce((a, r) => a + r.by[c], 0);
  const mx = Math.max(1, ...Object.values(by));
  $('#smMix').innerHTML = s.cam ? Object.keys(by).map(c => '<div class="mrow"><span>' + NAMES[c] + '</span><div class="mbar" style="width:' +
    (100 * by[c] / mx).toFixed(0) + '%"></div><span>' + by[c] + '</span></div>').join('') : '<p class="muted">Camera coaching was off.</p>';
  $('#smRounds').innerHTML = '<tr><th>Round</th><th>Punches</th><th>Combos</th><th>Guard</th></tr>' + R.map(r =>
    '<tr><td>' + r.n + '</td><td>' + (s.cam ? r.punches : '–') + '</td><td>' + (r.combos ? r.hits + '/' + r.combos : '–') +
    '</td><td>' + (r.guard != null ? r.guard + '%' : '–') + '</td></tr>').join('');
  const fc = {}; for (const r of R) for (const f in r.faults) fc[f] = (fc[f] || 0) + r.faults[f];
  const top = Object.keys(fc).sort((a, b) => fc[b] - fc[a]).slice(0, 3);
  $('#smFix').innerHTML = top.length ? top.map(f => '<div class="card" style="margin-bottom:10px"><h3>' + esc(FAULTS[f].label) +
    ' <span class="tag">' + fc[f] + '×</span></h3><p>' + esc(FAULTS[f].tip[0]) + '</p></div>').join('')
    : '<p>' + (s.cam ? 'Nothing stood out. Clean work.' : 'Turn on camera coaching to get form notes.') + '</p>';
  const h = store.get('history', []);
  h.unshift({ d: new Date().toLocaleString(), name: s.plan.name, rounds: R.length, punches: s.cam ? punches : null,
    acc: s.cam && combos ? Math.round(100 * hits / combos) : null, guard, mins });
  store.set('history', h.slice(0, 50));
  $('#run').hidden = true; $('#home').hidden = true; $('#summary').hidden = false;
  window.scrollTo(0, 0);
}

function renderHistory() {
  const h = store.get('history', []);
  if (!h.length) { $('#hist').innerHTML = '<p class="muted">Finished workouts show up here, saved on this phone only.</p>'; return; }
  const mx = Math.max(1, ...h.map(x => x.punches || 0));
  $('#hist').innerHTML = h.slice(0, 10).map(x => '<div class="hrow"><span><b>' + esc(x.name) + '</b><br><span class="muted">' + esc(x.d) +
    ' · ' + esc(x.rounds) + ' rounds' + (x.acc != null ? ' · ' + esc(x.acc) + '% combos' : '') + (x.guard != null ? ' · guard ' + esc(x.guard) + '%' : '') +
    '</span></span><div class="hbar" style="width:' + (100 * (x.punches || 0) / mx).toFixed(0) + '%"></div><span>' + (x.punches != null ? esc(x.punches) : '–') + '</span></div>').join('');
}

function goHome() {
  $('#run').hidden = true; $('#summary').hidden = true; $('#home').hidden = false;
  renderHistory();
}

// ---------------- home wiring ----------------
$('#wlist').innerHTML = WORKOUTS.map(w => '<div class="card"><h3>' + esc(w.name) + '<span class="tag">' + esc(w.level) + '</span></h3>' +
  '<div class="meta">' + w.rounds + ' rounds × ' + fmt(w.work) + ' · ' + w.rest + ' s rest</div><p>' + esc(w.blurb) + '</p>' +
  '<button class="btnB" data-w="' + w.id + '">Start</button></div>').join('');
$('#wlist').addEventListener('click', e => {
  const b = e.target.closest('button[data-w]'); if (!b) return;
  startSession(WORKOUTS.find(w => w.id === b.dataset.w), false);
});
$('#lvRounds').innerHTML = [1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => '<option value="' + n + '">' + n + '</option>').join('');
const lvMap = { lvRounds: 'rounds', lvWork: 'work', lvRest: 'rest', lvLevel: 'level', lvFocus: 'focus' };
for (const id in lvMap) { const el = $('#' + id); el.value = live[lvMap[id]]; el.addEventListener('change', () => { live[lvMap[id]] = el.value; store.set('live', live); }); }
const stMap = { stMode: 'mode', stStance: 'stance', stNames: 'names', stVoice: 'voice', stRate: 'rate', stCam: 'cam', stModel: 'model' };
for (const id in stMap) { const el = $('#' + id); el.value = settings[stMap[id]]; el.addEventListener('change', () => { settings[stMap[id]] = el.value; store.set('settings', settings); }); }
const livePlan = () => liveWorkout({ rounds: +live.rounds, work: +live.work, rest: +live.rest, level: live.level, focus: live.focus });
$('#lvStart').addEventListener('click', () => startSession(livePlan(), false));
$('#quickStart').addEventListener('click', () => startSession(livePlan(), false));
$('#checkBtn').addEventListener('click', () => startSession({ name: 'Camera check', rounds: 0 }, true));
$('#pauseBtn').addEventListener('click', () => {
  if (!S) return;
  const ph = S.phases[S.pi], now = performance.now();
  if (!S.paused) { S.paused = true; S.pausedAt = now; $('#pauseBtn').textContent = 'Resume'; if ('speechSynthesis' in window) speechSynthesis.cancel(); $('#rPhase').textContent = 'Paused'; }
  else {
    const d = now - S.pausedAt; S.paused = false;
    if (ph) { ph.end += d; ph.start += d; }
    S.nextCall += d; if (S.exp) { S.exp.start += d; S.exp.end += d; }
    $('#pauseBtn').textContent = 'Pause'; $('#rPhase').textContent = ph && ph.kind === 'rest' ? 'Rest' : 'Work';
  }
});
$('#endBtn').addEventListener('click', () => finish(false));
$('#smHome').addEventListener('click', goHome);
renderHistory();
