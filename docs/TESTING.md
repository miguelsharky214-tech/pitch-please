# PITCH PLEASE! — test report (v1.0.0)

These are real runs, done on 4 Dec 2026 in a Linux workspace with headless Google Chrome (Playwright) and Node 22. Screenshots are in `docs/screenshots/`.

## 1. Voice engine (synthetic audio): `node tests/voice-engine.test.mjs` → **55/55 pass**

| Test | Result |
|---|---|
| Pitch accuracy at 100, 150, 200, 250, 300, 400 and 500 Hz, pure sine and harmonic "voice", at both 44.1 and 48 kHz | Median error 0.0–0.4 cents (sine) and ~4.7 cents (voice with vibrato) |
| Range edges 70 / 800 / 950 Hz | Within 5 cents |
| Same pitch played at 4 amplitudes (0.02 → 0.8, a 32× range) | Identical control strength (0.509) at every amplitude: **loudness does not change flight** |
| White noise at 4 levels, low-frequency rumble | 0 voiced frames |
| Hum over steady background noise (adaptive gate) | Detected |
| Voice with the fundamental removed (harmonics 2–8 only) | Resolves to the true 160 Hz |
| Single octave-up and octave-down glitches | Folded back (0 cents deviation) |
| Sustained real octave jump | Accepted after 5 frames |
| 100 ms dropout | Tolerated (150 ms grace) |
| 300 ms silence | Falls |
| Silence → hum onset latency | **59 ms**, including the analysis window |
| Hover pitch → +6 semitones, time until FLY | **59 ms** |
| Zone mapping, hysteresis (a wobble around the boundary gives 0 flickers), maximum climb at ≥ +7 semitones | Pass |
| 110 Hz (adult) and 300 Hz (child) voices each hover at their own baseline | Pass |

### v1.1 additions (voice engine now **80/80**)
- **Vowels:** "Aaah", "Eeee" and "Ooo" at 110 / 220 / 330 Hz are tracked within 6 cents.
  - This round found and fixed a real bug: bright "Eeee" vowels at 110–220 Hz were misread by 60–110 cents. The detector now takes the deepest dip within ±6 % of the first candidate.
- Changing the vowel at the same pitch keeps Nugget hovering.
- Short repeated syllables ("aah, aah, aah": 300 ms on, 120 ms off) stay 100 % voiced.
- **Own sound effects leaking into the mic** (slide whistle, boing, squeak, plink, score ding, at quiet and loud levels): 0 voiced frames, so they can't make a silent chicken fly.
- A real "Aaah" that starts during an effect is still detected within 176 ms.
- Another real bug found and fixed: the adaptive noise gate used to learn from our own effects and from rejected voice frames. It could creep up until the player's voice was locked out. The fake-mic browser test showed this, with a hum at second 7 being ignored. The gate now only learns from untonal background and is capped. After the fix, the same test catches that hum.
- **Sound output check (headless Chrome, analyser on the effects bus):** in voice mode, effects peak at 0.21–0.38 with music at 0.16. The score sound now plays on every obstacle.

### v1.2: "Bawk" (voice engine now **86/86**)
- A synthetic "bawk bawk bawk" (B burst + "aw" vowel + k release, at 2.5, 3 and 3.5 per second) hovers in 100 % of frames.
- A higher "BAWK!" climbs in 100 % of frames.
- Auto-calibration finds the baseline from bawks in about 1 s.
- When the bawks stop, Nugget starts falling within 0.35 s.
- The gap tolerance is now 0.22 s (was 0.15 s), which covers the breaks between bawks.

## 2. Fairness + calibration: `node tests/fairness.test.mjs` → **16/16 pass**

- **Reachability:** checked for 400 seeds × 260 gates = 103,600 consecutive pairs, with 0.28 s reaction time, 0.12 s mic latency, 62 % of max climb and 85 % of normal fall assumed. **0 impossible pairs.** The always-open band is never smaller than 0.15 of playable height.
- The first 5 gates move by at most 0.12 of playable height.
- **Latency-limited bot.** It acts on 0.30 s-old observations and can only use the same commands a player has. It flew 120 seeds per layout, up to 220 gates each:
  - 390×844: 119/120 runs cleared all 220 gates (1 death, at gate 204)
  - 360×800: 119/120 cleared (1 death, at gate 204)
  - 1366×768: 118/120 cleared (2 deaths; earliest at gate 164)
  - In every case, the only deaths were in the "Absolute Madness" stage, on moving gaps. No bot died before gate 164.
- **Difficulty curve:** openings are 42/36/32/29/27/25 % as specified. Speed rises from 0.33 to a cap of 0.52 play-widths per second.
- **Calibration:**
  - Automatic: finds a steady hum (150.2 Hz for a 150 Hz input) and ignores a sliding, unsteady pitch.
  - Manual 3-step: completes in 2.5 s.

## 3. Real browser pipeline with a fake microphone (Chrome `--use-file-for-fake-audio-capture`)

A WAV file was played into the browser's real `getUserMedia` stream. The script was: silence → 150 Hz hum → +6 semitones → silence → hum → silence.

- PLAY → microphone on → "Give me a hum!" → **auto-calibrated to 150.1 Hz**, then took off.
- Hum: altitude held exactly (vy = 0.000).
- +6 semitones: climbed at up to 0.45 H/s; the face changed from hover to ascend to high.
- Silence: fell (panicked face), descent ramping toward the maximum.
- Hum again: caught and hovered.
- **Manual calibration with the fake mic:** baseline 140 Hz; `fullAt` became 6.3 semitones from a +7 semitone "higher" note. It was saved to LocalStorage, then the game went straight into play.

## 4. Music ↔ microphone interference (`tests/music-interference.html`, OfflineAudioContext)

The soundtrack was rendered offline, mixed into the "mic" with room noise, and run through the real pipeline with the chicken silent.

| Soundtrack | Coupling into mic | Voiced frames | Chicken flies |
|---|---|---|---|
| Voice-safe percussion (used during voice play), intensity 0 and 3 | 0.3 and 1.0 (full scale) | **0 %** | **0 %** |
| Full melody (menus / touch mode) | 0.3–1.0 | 19–29 % | 13–20 % |
| Voice-safe percussion **plus** a player's steady hum | 0.15 / 0.3 / 1.0 | 99.9 / 99.9 / 79–85 % | 0 % (hum = hover) |

**Conclusion:** the melody *would* move a silent chicken, so it is switched off during voice play, as the spec requires. The noise-only percussion never does, even at full volume, and the player's hum still tracks through it.

Pitched sound effects add a second safeguard: they can only *continue* a hum that is already being sung, never start one.

## 5. Functional browser tests (headless Chrome)

Run at **360×800, 390×844, 430×932, 768×1024 and 1366×768**:

- Menu loads with no console errors.
- No horizontal or vertical scrolling.
- All menu buttons are inside the viewport and at least 44 px.
- Touch Mode → ready → takeoff.
- An automated touch bot reached score 107–108 at every size. Every obstacle type (hanging, ground, swinging, moving, windmill, scarecrow) and the night environment appeared.
- Pause (Esc), then resume (Esc).
- Game over: stats saved to LocalStorage; separate voice/touch bests.
- Enter restarts in **4–53 ms**, with no reload and no new permission prompt.
- Microphone unavailable → "Microphone unavailable." with TRY AGAIN / PLAY WITH TOUCH. Touch fallback works.
- Share on desktop (no Web Share API) → fallback sheet. "Copy challenge" put the correct text on the clipboard; "Download card" saved `pitch-please-N.png`.
- Resizing mid-game (portrait → landscape → portrait) keeps the run going and the layout correct. On touch devices, a flat landscape phone pauses and asks the player to turn it upright.
- Tab hidden → game pauses and audio is suspended.
- Debug mode (`?debug=1`): stats, simulated pitch, invincibility, collision overlay, score jumps, sound and music previews all work. The sprite preview page loads every animation.
- The collision overlay confirms hit shapes match the art for hay, ropes, windmill blades (circle), scarecrow (body, arms and hat boxes) and the swinging bale.
- Per-frame JavaScript cost at 390×844 @3× DPR: **0.3 ms median, 0.4 ms p95** on the test machine.
- Initial download: **1.17 MB** uncompressed (target ≤ 3 MB).

## 6. Not verified here (needs real hardware)

- A real human voice through a real phone microphone and speaker: echo-cancellation behaviour, Bluetooth headsets, and noisy rooms.
- iPhone Safari, Samsung Internet, Firefox and desktop Safari. Only Chromium was available, so the WebKit and Gecko audio paths, `getUserMedia` constraint support and the Web Share file-sharing sheet are untested.
- Real frame rate on mid-range Android and older iPhones. The automatic quality reduction is implemented but has not been seen to trigger on real hardware.
- Notch, safe-area and address-bar behaviour on physical devices. CSS `env()` and `dvh` are in place.
- How the procedural sounds and music actually sound. The audio graph renders without errors, but nobody has listened to it here.
- The live GitHub Pages URL (pending repository creation).
