// Boxing Coach core: punch / defence detection from MediaPipe pose landmarks,
// combo checking and workout data. No DOM here, so it can be tested in Node.

export const NAMES = {
  '1': 'Jab', '2': 'Cross', '3': 'Lead hook', '4': 'Rear hook',
  '5': 'Lead uppercut', '6': 'Rear uppercut', slip: 'Slip', roll: 'Roll'
};

export const WORKOUTS = [
  { id: 'back', name: 'Back in the gym', level: 'Easy', rounds: 3, work: 120, rest: 60, tempo: [5, 7], burn: 0,
    calls: ['1', '1', '1-1', '2', '1-2', '1-2', '1-1-2'],
    blurb: 'Three short rounds to find your rhythm again. Jabs and one-twos only.' },
  { id: 'basics', name: 'Fundamentals', level: 'Easy', rounds: 4, work: 180, rest: 60, tempo: [4, 6], burn: 0,
    calls: ['1', '1-2', '1-1-2', '1-2-3', '2-3-2', '1-2-3-2', '3-2'],
    blurb: 'The six punches you will use most, called at a steady pace.' },
  { id: 'flow', name: 'Shadow flow', level: 'Medium', rounds: 5, work: 180, rest: 60, tempo: [3.5, 5], burn: 0,
    calls: ['1-2', '1-2-slip', 'slip-2-3-2', '1-1-2', '1-2-roll-2', '1-6-3-2', '3-2-3', '1-2-3-roll'],
    blurb: 'Combos with slips and rolls. Move your head after every combo.' },
  { id: 'bag', name: 'Heavy bag power', level: 'Medium', rounds: 5, work: 120, rest: 60, tempo: [4, 6], burn: 20,
    calls: ['1-2', '2-3-2', '1-2-3', '1-2-5-2', '3-4', '1-6-3-2', '2-3'],
    blurb: 'Sit down on your punches. The last 20 seconds of each round are all-out straights.' },
  { id: 'speed', name: 'Speed and defence', level: 'Hard', rounds: 4, work: 120, rest: 45, tempo: [2.5, 3.5], burn: 15,
    calls: ['1-1', '1-2', 'slip', 'roll', '1-2-slip-2', 'slip-slip-2', '1-2-roll-3', '2-roll-2-3'],
    blurb: 'Fast calls and short rest. Stay light on your feet.' },
  { id: 'burner', name: 'Bag burner', level: 'Hard', rounds: 6, work: 90, rest: 30, tempo: [2.5, 3.5], burn: 30,
    calls: ['1-2', '1-2-3', '2-3-2', '3-2-3', '1-2-3-4', '5-6', '1-2-5-6'],
    blurb: 'Short, hard rounds for conditioning. The last 30 seconds are all-out.' }
];

export const POOLS = {
  easy: ['1', '2', '1-1', '1-2', '1-1-2', '1-2-3'],
  medium: ['1-2-3', '2-3-2', '1-2-slip', '3-2', '1-2-3-2', 'slip-2', '1-2-roll'],
  hard: ['1-6-3-2', 'slip-2-3-2', '1-2-roll-3', '3-4-3', '1-2-5-2', '1-2-3-roll-3-2', '5-6-3-2']
};

// Build a live-coach plan from the builder settings.
export function liveWorkout({ rounds = 3, work = 180, rest = 60, level = 'easy', focus = 'all' }) {
  let calls = POOLS.easy.slice();
  if (level !== 'easy') calls = calls.concat(POOLS.medium);
  if (level === 'hard') calls = calls.concat(POOLS.hard);
  if (focus === 'defence') calls = calls.concat(['slip', 'roll', '1-2-slip', 'slip-2', '1-roll-3']);
  if (focus === 'power') calls = calls.filter(c => c.length > 1).concat(['2-3-2', '1-2-3', '3-2']);
  const tempo = { easy: [4.5, 6.5], medium: [3.5, 5], hard: [2.5, 3.8] }[level] || [4, 6];
  if (focus === 'speed') { tempo[0] *= 0.75; tempo[1] *= 0.75; }
  return { id: 'live', name: 'Live coach', level: level[0].toUpperCase() + level.slice(1), rounds, work, rest,
    tempo, burn: focus === 'power' || focus === 'speed' ? 20 : 0, calls, adaptive: true,
    blurb: 'The coach watches you and adjusts the calls.' };
}

export const comboText = (c, names = true) =>
  c.split('-').map(t => names ? NAMES[t] : (t === 'slip' || t === 'roll' ? NAMES[t] : t)).join(', ');

// ---------- small vector helpers ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const angleAt = (a, b, c) => {
  const u = norm(sub(a, b)), v = norm(sub(c, b));
  return Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180 / Math.PI;
};

export const LM = { nose: 0, ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, la: 27, ra: 28 };

function newArm() {
  return { state: 0, base: 0.4, armLen: 0, peak: 0, t0: 0, start: null, peakAngle: 0, peakElbowU: -1,
    rot0: 0, rotMax: 0, maxUp: 0, maxIn: 0, otherLow: false, last: -1e9, buf: [] };
}

// Analyzer: feed it one pose per frame. It returns events:
// {type:'punch', code:'1'..'6', ...} {type:'slip'} {type:'roll'} {type:'fault', key}
export class Analyzer {
  constructor(stance = 'orthodox') { this.stance = stance; this.reset(); }

  reset() {
    this.sm = null;
    this.arms = { l: newArm(), r: newArm() };
    this.head = { bx: null, by: null, slipT: -1e9, rollT: -1e9, hist: [] };
    this.frames = 0; this.guardFrames = 0; this.lowSince = null; this.narrowSince = null;
    this.lastT = 0; this.visible = false; this.info = {};
  }

  smooth(world) {
    const p = world.map(w => [w.x, w.y, w.z]);
    if (!this.sm) { this.sm = p; return p; }
    const a = 0.6;
    this.sm = this.sm.map((s, i) => add(mul(s, 1 - a), mul(p[i], a)));
    return this.sm;
  }

  // world: worldLandmarks[0] (metres, hip-centred), img: landmarks[0] (normalised, has visibility)
  frame(world, img, t) {
    const ev = [];
    const vis = i => (img[i].visibility == null ? 1 : img[i].visibility);
    const upperOk = vis(LM.ls) > 0.5 && vis(LM.rs) > 0.5;
    this.visible = upperOk;
    if (!upperOk) { this.lastT = t; return ev; }
    const w = this.smooth(world);
    const ls = w[LM.ls], rs = w[LM.rs], nose = w[LM.nose];
    const shMid = mul(add(ls, rs), 0.5), hipMid = mul(add(w[LM.lh], w[LM.rh]), 0.5);
    const sw = Math.max(0.15, len(sub(ls, rs)));
    // body frame: X toward the person's left, U up, F forward (toward where the nose points)
    const U = norm(sub(shMid, hipMid));
    let X = sub(ls, rs); X = norm(sub(X, mul(U, dot(X, U))));
    let F = norm(cross(X, U));
    if (dot(sub(nose, shMid), F) < 0) F = mul(F, -1);
    const body = p => { const d = sub(p, shMid); return [dot(d, X) / sw, dot(d, U) / sw, dot(d, F) / sw]; };
    const rot = Math.atan2(ls[2] - rs[2], ls[0] - rs[0]) * 180 / Math.PI;
    const lead = this.stance === 'southpaw' ? 'r' : 'l';

    const sides = { l: [LM.ls, LM.le, LM.lw], r: [LM.rs, LM.re, LM.rw] };
    const wristU = {};
    for (const s of ['l', 'r']) wristU[s] = body(w[sides[s][2]])[1];
    this.info = { wristU, sw };

    for (const s of ['l', 'r']) {
      const [si, ei, wi] = sides[s];
      if (vis(wi) < 0.3 || vis(ei) < 0.3) continue;
      const A = this.arms[s], sh = w[si], el = w[ei], wr = w[wi];
      const seg = len(sub(sh, el)) + len(sub(el, wr));
      A.armLen = A.armLen ? A.armLen * 0.9 + seg * 0.1 : seg;
      const reach = len(sub(wr, sh)) / A.armLen;
      const ang = angleAt(sh, el, wr);
      const wb = body(wr), eb = body(el);
      const other = s === 'l' ? 'r' : 'l';
      A.buf.push([t, wb]);
      while (A.buf.length > 1 && t - A.buf[0][0] > 300) A.buf.shift();
      if (A.state === 0) {
        if (reach < A.base + 0.1) A.base = Math.min(0.6, Math.max(0.2, A.base * 0.97 + reach * 0.03));
        if (reach > Math.max(0.62, A.base + 0.17) && wb[1] > -0.7 && t - A.last > 150) {
          // start point: where the wrist was ~300 ms ago, lowest point for uppercuts
          const start = A.buf[0][1].slice();
          for (const [, b] of A.buf) if (b[1] < start[1]) start[1] = b[1];
          Object.assign(A, { state: 1, t0: A.buf[0][0], tTrig: t, start, peak: reach, peakAngle: ang, peakElbowU: eb[1], peakF: wb[2], peakU: wb[1],
            rot0: rot, rotMax: 0, maxUp: 0, maxIn: 0, otherLow: false });
        }
      } else {
        if (reach > A.peak) { A.peak = reach; A.peakAngle = ang; A.peakElbowU = eb[1]; A.peakF = wb[2]; A.peakU = wb[1]; }
        const inward = s === 'l' ? A.start[0] - wb[0] : wb[0] - A.start[0];
        A.maxUp = Math.max(A.maxUp, wb[1] - A.start[1]);
        A.maxIn = Math.max(A.maxIn, inward);
        A.rotMax = Math.max(A.rotMax, Math.abs(((rot - A.rot0 + 540) % 360) - 180));
        if (wristU[other] < -0.3) A.otherLow = true;
        if (reach < A.peak - 0.18 || reach < A.base + 0.08 || t - A.t0 > 1400) {
          A.state = 0; A.last = t;
          const p = this.classify(s, s === lead, t - A.t0);
          if (p) ev.push(p, ...this.punchFaults(p));
        }
      }
    }

    // head movement: slips and rolls (camera-aligned, hip-centred metres)
    const H = this.head, nx = nose[0] / sw, ny = nose[1] / sw;
    if (H.bx === null) { H.bx = nx; H.by = ny; }
    const dx = nx - H.bx, dy = ny - H.by;
    if (dy > 0.28 && t - H.rollT > 800) { H.rollT = t; ev.push({ type: 'roll', code: 'roll', t }); }
    else if (Math.abs(dx) > 0.3 && dy <= 0.28 && t - H.slipT > 700 && t - H.rollT > 500) {
      H.slipT = t; ev.push({ type: 'slip', code: 'slip', t });
    }
    if (Math.abs(dx) < 0.15 && dy < 0.15) { H.bx = H.bx * 0.98 + nx * 0.02; H.by = H.by * 0.98 + ny * 0.02; }
    H.hist.push([t, nx]);
    while (H.hist.length && t - H.hist[0][0] > 8000) H.hist.shift();

    // guard: both hands at face height when not punching
    if (this.arms.l.state === 0 && this.arms.r.state === 0) {
      this.frames++;
      const up = wristU.l > -0.2 && wristU.r > -0.2;
      if (up) { this.guardFrames++; this.lowSince = null; }
      else if (this.lowSince === null) this.lowSince = t;
      else if (t - this.lowSince > 1500) { ev.push({ type: 'fault', key: 'guard', t }); this.lowSince = t + 4000; }
    }

    // stance width, only when the feet are in view
    if (vis(LM.la) > 0.6 && vis(LM.ra) > 0.6) {
      const la = w[LM.la], ra = w[LM.ra];
      const feet = Math.hypot(la[0] - ra[0], la[2] - ra[2]) / sw;
      if (feet < 0.8) {
        if (this.narrowSince === null) this.narrowSince = t;
        else if (t - this.narrowSince > 4000) { ev.push({ type: 'fault', key: 'stance', t }); this.narrowSince = t + 15000; }
      } else this.narrowSince = null;
    }
    this.lastT = t;
    return ev;
  }

  classify(s, isLead, dur) {
    const A = this.arms[s];
    if (dur < 60 || A.peakU < -0.8) return null;
    let kind = null;
    if (A.peak >= 0.84 && A.peakAngle >= 135 && A.peakF > 0.8) kind = 'straight';
    else if (A.maxUp >= 0.3 && A.maxUp >= A.maxIn * 0.8) kind = 'upper';
    else if (A.maxIn >= 0.2 || (A.peakElbowU > -0.3 && A.peakAngle < 130)) kind = 'hook';
    else if (A.peak >= 0.78 && A.peakF > 0.8) kind = 'straight';
    if (!kind) return null;
    const code = { straight: isLead ? '1' : '2', hook: isLead ? '3' : '4', upper: isLead ? '5' : '6' }[kind];
    return { type: 'punch', code, kind, hand: s, lead: isLead, t: A.tTrig, dur, peak: A.peak,
      angle: A.peakAngle, rot: A.rotMax, otherLow: A.otherLow };
  }

  punchFaults(p) {
    const f = [];
    if (p.otherLow) f.push({ type: 'fault', key: 'otherHand', t: p.t });
    if (p.kind === 'straight' && p.angle < 150) f.push({ type: 'fault', key: 'extend', t: p.t });
    if (p.kind === 'straight' && p.dur > 950) f.push({ type: 'fault', key: 'snap', t: p.t });
    if (p.code === '2' && p.rot < 12) f.push({ type: 'fault', key: 'rotate', t: p.t });
    return f;
  }

  guardPct() { return this.frames ? Math.round(100 * this.guardFrames / this.frames) : null; }

  headStill() {
    const h = this.head.hist;
    if (h.length < 20 || h[h.length - 1][0] - h[0][0] < 7000) return false;
    const xs = h.map(v => v[1]), m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
    return sd < 0.05;
  }
}

export const FAULTS = {
  guard: { label: 'Guard dropped', tip: ['Hands up. Gloves back to your chin.', 'Guard up! Keep your hands by your face.'] },
  otherHand: { label: 'Other hand dropped while punching', tip: ['Keep your other hand home while you punch.'] },
  extend: { label: 'Straights not fully extended', tip: ['Reach full extension on your straight punches.'] },
  snap: { label: 'Slow to bring punches back', tip: ['Snap your punches back to your guard faster.'] },
  rotate: { label: 'Little rotation on the cross', tip: ['Turn your rear hip and shoulder into the cross.'] },
  head: { label: 'Head too still', tip: ['Move your head. Slip or roll after your combos.'] },
  stance: { label: 'Stance too narrow', tip: ['Widen your stance. Feet about shoulder width apart.'] },
  pace: { label: 'Low work rate', tip: ['Keep your hands busy. Throw more.'] }
};

export const PRAISE = ['Nice.', 'Good work.', 'Sharp.', 'That\'s it.', 'Beautiful.', 'Crisp.'];

// Longest common subsequence length
function lcs(a, b) {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      m[i][j] = a[i - 1] === b[j - 1] ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
  return m[a.length][b.length];
}

// Compare what was called with what the camera saw.
export function judgeCombo(called, seen, names = true) {
  const want = called.split('-');
  const got = seen.slice(0, want.length + 2);
  const score = want.length ? lcs(want, got) / want.length : 0;
  const ok = score === 1 && got.length <= want.length + 1;
  let note = '';
  if (!got.length) note = 'I didn\'t see that one.';
  else if (!ok) {
    let i = 0;
    while (i < want.length && got[i] === want[i]) i++;
    const nm = t => names ? NAMES[t] : t;
    if (i >= want.length) note = 'Extra punches after the combo.';
    else if (i >= got.length) note = `Missing the ${NAMES[want[i]].toLowerCase()} at the end.`;
    else note = `Called ${nm(want[i])}, saw ${nm(got[i])}.`;
  }
  return { ok, score, note };
}
