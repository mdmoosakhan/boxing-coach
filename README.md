# Boxing Coach

A boxing coach that runs in Safari on an iPhone. Prop the phone up, pick a workout, and it calls combos out loud, times your rounds and rests, and uses the front camera to spot your punches and give form tips.

Everything runs on the phone. The camera picture is never recorded or uploaded.

## What it does

- **Preset workouts:** Back in the gym, Fundamentals, Shadow flow, Heavy bag power, Speed and defence, Bag burner.
- **Live coach:** you set rounds, round length, rest, level and focus. It calls more of the combos you miss and speeds up when you land them.
- **Combo check:** after each call it compares what it saw with what it called ("Called Cross, saw Rear hook").
- **Form tips, spoken:** guard dropped, other hand dropped while punching, straights not fully extended, slow return, no rotation on the cross, head too still, stance too narrow, low work rate.
- **Round summaries** in the rest period, and a session summary with punch mix, combo accuracy and guard percentage. History is kept on the phone (localStorage).
- **Camera check** screen that tells you if you are in frame, at a good distance, and names each punch it sees.

Punch numbers: 1 jab, 2 cross, 3 lead hook, 4 rear hook, 5 lead uppercut, 6 rear uppercut. Orthodox and southpaw are both supported.

## Running it

The camera only works on an HTTPS page, so the app has to be hosted. Any static host works (GitHub Pages, Netlify, Cloudflare Pages). There is no build step: serve this folder as is.

On the iPhone:

1. Open the page in Safari and allow the camera when asked.
2. Share, then Add to Home Screen, to open it full screen like an app.
3. Set Auto-Lock to Never while training, flip the ring/silent switch to ring, and turn the volume up (or use a Bluetooth speaker).

Phone placement:

- **Shadow boxing:** phone at chest height, facing you, 2 to 3 metres away. Head, hands and hips in the picture; feet too for stance tips.
- **Heavy bag:** phone off to the side of the bag at about 45 degrees, 2 to 3 metres back, so the bag doesn't hide your arms.

Requirements: iOS 16.4 or later in Safari (tested target: iPhone 11 Pro Max). Works in desktop Chrome, Edge and Safari too.

## How it works

- `index.html` – layout and styles.
- `app.js` – screens, round timer, voice (Web Speech API), bell sounds (Web Audio), camera, session flow, summary and history.
- `core.js` – the coach's brain, with no browser code: punch, slip and roll detection from pose landmarks, form faults, combo judging, workout lists.
- `vendor/` – [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) 0.10.21 (Apache 2.0), bundled so nothing loads from a CDN at run time.
- `models/` – MediaPipe Pose Landmarker lite and full models (Apache 2.0).
- `test/detector.test.mjs` – synthetic skeleton test for the detector: `node test/detector.test.mjs`.

Detection uses the 3D "world" landmarks from MediaPipe and turns them into a body frame (across, up, forward), so it works from the front and roughly from the side. A punch is an arm extending well past its guard position:

- **Straight** (jab or cross): arm nearly straight at the peak and the fist well forward.
- **Hook:** elbow bent and raised to shoulder height, fist travelling across.
- **Uppercut:** elbow bent and fist rising from below the shoulder.
- **Slip / roll:** head moves sideways / drops relative to the hips.

## Limits

- It reads body position, not impact. It can't tell a hard punch from a soft one, and it doesn't know when you hit the bag.
- The bag can hide your arms; side-on placement helps. Slips are read best when you face the phone.
- Left and right can flip for a frame when you turn side-on. Counts are a guide, not a score.
- Hooks and uppercuts thrown tight and short may be missed. Run Camera check to see what it picks up from your spot.
- Voice depends on iOS speech voices; download a better English voice in Settings > Accessibility > Spoken Content if it sounds robotic.

## Ideas for later

- Record a round and replay it with the skeleton drawn on.
- Count punches per minute and track it over weeks.
- A native iOS version using Apple's Vision body pose for faster tracking.
