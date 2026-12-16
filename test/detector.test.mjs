import { Analyzer, judgeCombo } from '../core.js';

// Synthetic skeleton in MediaPipe world coords (metres, hip-centred, y down, z toward camera negative)
const base = {
  0: [0, -0.68, -0.1],
  11: [0.18, -0.5, 0], 12: [-0.18, -0.5, 0],
  13: [0.16, -0.25, -0.1], 14: [-0.16, -0.25, -0.1],
  15: [0.1, -0.52, -0.2], 16: [-0.1, -0.52, -0.2],
  23: [0.1, 0, 0], 24: [-0.1, 0, 0], 27: [0.2, 0.9, 0], 28: [-0.2, 0.9, 0.1]
};
const poses = {
  jab: { 13: [0.16, -0.5, -0.28], 15: [0.12, -0.5, -0.56] },
  cross: { 14: [-0.12, -0.5, -0.28], 16: [-0.05, -0.5, -0.56], 11: [0.17, -0.5, 0.08], 12: [-0.17, -0.5, -0.08] },
  lhook: { 13: [0.36, -0.48, -0.16], 15: [0.0, -0.5, -0.38] },
  rhook: { 14: [-0.36, -0.48, -0.16], 16: [0.0, -0.5, -0.38] },
  rupper: { 14: [-0.16, -0.3, -0.2], 16: [-0.06, -0.72, -0.38] },
  lupper: { 13: [0.16, -0.3, -0.2], 15: [0.06, -0.72, -0.38] },
  slip: { 0: [0.16, -0.64, -0.1], 11: [0.28, -0.48, 0], 12: [-0.06, -0.52, 0], 15: [0.22, -0.52, -0.2], 16: [0.02, -0.52, -0.2], 13: [0.26, -0.25, -0.1], 14: [-0.04, -0.25, -0.1] },
  roll: { 0: [0, -0.5, -0.15], 11: [0.18, -0.36, 0], 12: [-0.18, -0.36, 0], 15: [0.1, -0.38, -0.2], 16: [-0.1, -0.38, -0.2], 13: [0.16, -0.12, -0.1], 14: [-0.16, -0.12, -0.1] },
  drop: { 15: [0.12, -0.1, -0.1], 16: [-0.12, -0.1, -0.1], 13: [0.18, -0.25, 0], 14: [-0.18, -0.25, 0] }
};
const pre = { lupper: { 15: [0.1, -0.35, -0.2] }, rupper: { 16: [-0.1, -0.35, -0.2] } };
function make(over = {}, k = 1) {
  const w = [], img = [];
  for (let i = 0; i < 33; i++) {
    const b = base[i] || [0, 0, 0], o = over[i] || b;
    const p = b.map((v, j) => v + (o[j] - v) * k + (Math.random() - 0.5) * 0.01);
    w.push({ x: p[0], y: p[1], z: p[2] });
    img.push({ x: 0.5, y: 0.5, visibility: base[i] ? 0.95 : 0.2 });
  }
  return { w, img };
}
const A = new Analyzer('orthodox');
let t = 0; const out = [];
const step = (over, k) => { const f = make(over, k); out.push(...A.frame(f.w, f.img, t)); t += 33; };
const hold = (n, over = {}, k = 1) => { for (let i = 0; i < n; i++) step(over, k); };
function punch(name) {
  if (pre[name]) for (let i = 1; i <= 4; i++) step(pre[name], i / 4);
  const p = poses[name];
  const blend = pre[name] ? Object.assign({}, pre[name]) : {};
  for (let i = 1; i <= 5; i++) step(p, i / 5);
  hold(2, p);
  for (let i = 4; i >= 0; i--) step(p, i / 5);
  hold(8);
}
hold(40);
for (const n of ['jab', 'cross', 'lhook', 'rhook', 'lupper', 'rupper', 'jab', 'jab', 'cross']) { out.length; const before = out.length; punch(n); console.log(n.padEnd(7), '->', out.slice(before).map(e => e.code || e.key).join(' ')); }
let before = out.length; for (let i = 1; i <= 6; i++) step(poses.slip, i / 6); hold(5, poses.slip); for (let i = 5; i >= 0; i--) step(poses.slip, i / 6); hold(15);
console.log('slip    ->', out.slice(before).map(e => e.code || e.key).join(' '));
before = out.length; for (let i = 1; i <= 6; i++) step(poses.roll, i / 6); hold(5, poses.roll); for (let i = 5; i >= 0; i--) step(poses.roll, i / 6); hold(15);
console.log('roll    ->', out.slice(before).map(e => e.code || e.key).join(' '));
before = out.length; for (let i = 1; i <= 5; i++) step(poses.drop, i / 5); hold(80, poses.drop); for (let i = 4; i >= 0; i--) step(poses.drop, i / 5); hold(15);
console.log('drop    ->', out.slice(before).map(e => e.code || e.key).join(' '));
console.log('guard %', A.guardPct());
console.log(judgeCombo('1-2-3', ['1', '2', '3']), judgeCombo('1-2-3', ['1', '4', '3']), judgeCombo('1-2', []), judgeCombo('1-2-slip', ['1', '2']));
