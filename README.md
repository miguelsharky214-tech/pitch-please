# PITCH PLEASE!

**Hum. Fly. Panic.**

PITCH PLEASE! is a voice-controlled endless arcade game. Nugget, a round and very dramatic chicken, flies through a farm full of hay bales, windmills and scarecrows. The only thing keeping Nugget in the air is your voice.

| Your voice | Nugget |
|---|---|
| Silence | Falls (and panics) |
| "Bawk bawk bawk…" at a comfortable pitch | Hovers |
| A higher "BAWK!" | Climbs |
| An even higher "BAAAWK!!" | Climbs faster, mouth wide open |

The game tells players to say **"Bawk"**, but any voiced sound works: a long "Baaawk", "Aaah", or a hum. Only *how high* you say it changes Nugget's height. Nugget tolerates gaps of up to 0.22 s between bawks (`physics.voiceGrace`), so "bawk… bawk… bawk" at about 3 per second keeps flying.

**Pitch** controls Nugget, not loudness. Your comfortable hum is measured when you start and becomes your baseline, so the game works for low adult voices and high children's voices alike.

**Privacy:** the microphone is analysed in the browser in real time. Nothing is recorded, saved or uploaded, and the game never asks for the camera.

Live: <https://miguelsharky214-tech.github.io/pitch-please/>

---

## Play locally

The game is plain static files: ES modules, no build step and no dependencies. Serve the folder over HTTP:

```bash
cd pitch-please
python3 -m http.server 8000
# open http://localhost:8000
```

Browsers only allow the microphone on `https://` pages or `localhost`. If you open `index.html` straight from disk, ES modules won't load.

### Controls
| | Voice (default) | Touch / keyboard fallback |
|---|---|---|
| Fly up | A higher "BAWK!" | Press and hold anywhere / **Space** / **↑** |
| Hover | "Bawk bawk…" at your comfortable pitch | Hold the **HOLD HOVER** pad / **→** |
| Fall | Be quiet | Let go |
| Pause | ⏸ button / **Esc** | |
| Restart | **Enter** on the game-over screen | |

Voice mode and touch mode keep **separate personal bests**. To switch modes, use **Use microphone / Use touch** on the game-over screen, **Switch to microphone / touch** in the pause menu, or **Use microphone instead** on the "Tap & hold to fly!" prompt. Switching starts a new run.

---

## Project structure

```
index.html            single-page game shell (menus are DOM, the game is canvas)
style.css             layout, safe areas, buttons, panels
manifest.webmanifest  install / fullscreen metadata
.nojekyll             serve files as-is on GitHub Pages
js/
  main.js             bootstrap, input wiring, lifecycle (visibility, resize, mic loss)
  game.js             state machine, fixed-timestep simulation, scoring, events
  config.js           ALL tuning values (physics, voice, difficulty, audio, palette, text)
  pitchDetector.js    YIN fundamental-frequency detector (pure, testable)
  voiceTracker.js     noise gate, confidence filter, octave correction, median + EMA, dropout grace
  calibration.js      baseline, pitch→control mapping with hysteresis, auto + manual calibration
  microphone.js       getUserMedia capture → analyser (never routed to speakers)
  physics.js          vertical flight model
  obstacles.js        gate generation, reachability check, geometry, collision
  difficulty.js       level table → parameters
  player.js           Nugget's animation state machine (sprites + squash/stretch/rotation)
  renderer.js         playfield + HUD drawing (score, notes, pitch meter, comic text)
  background.js       parallax layers, time-of-day palettes, birds, butterflies, fireflies
  particles.js        pooled particles (feathers, sparkles, confetti, straw, sweat)
  sprites.js          atlas loader, anchored drawing
  audio.js            procedural cartoon sound effects (Web Audio)
  music.js            "THE GREAT CHICKEN ESCAPE": procedural soundtrack with dynamic layers
  achievements.js     ranks, unlocks, game-over messages
  storage.js          LocalStorage (settings, calibration, stats, achievements)
  sharing.js          canvas score card + Web Share / clipboard / download fallbacks
  ui.js               DOM screens, prompts and toasts
  debug.js            ?debug=1 developer panel (loaded only in debug mode)
  rng.js              seeded RNG for reproducible runs
assets/
  atlas.json          frame sizes, anchors and fps for every animation
  chicken/ obstacles/ collectibles/ effects/ backgrounds/   processed sprite strips
  fonts/              Fredoka (SIL Open Font License), self-hosted
  branding/           Open Graph image and app icons
tools/
  prepare-assets/     prepare.py (sprite slicing), compress.py, branding generator, source sheets
  sprite-preview/     dev page to inspect every animation frame by frame
tests/
  voice-engine.test.mjs   synthetic-audio tests of the voice pipeline (Node)
  fairness.test.mjs       obstacle reachability + latency-limited bot + calibration (Node)
  music-interference.html soundtrack → mic → pitch detector interference test (browser)
```

---

## Tuning

Everything lives in **`js/config.js`**.

### Difficulty
- `levels[]`: one entry per level, with the score where it starts (`from`), opening size `gap` (fraction of playable height), scroll `speed` (play-widths per second), `spacing` between obstacles, the largest height change between neighbouring gates (`maxDy`), and which obstacle `types` appear.
- `endless`: the hardest values for score 151 and up (`gapMin`, `speedMax`, `rampScore`).
- `world.reactionTime`, `world.micLatency`, `world.ascentUse`, `world.descentUse`: the assumptions the generator uses to reject impossible sequences. Raise them for a gentler game.
- `world.practiceTime`: seconds before the first obstacle arrives.
- `world.recoveryEvery`: how often a wide, easy "recovery" gate appears.
- `chicken.widthU` / `chicken.hitRadiusOfWidth`: how big Nugget is drawn, and how big the forgiving hit circle is.
- `physics.*`: ascent, descent, acceleration and the vocal grace period.

### Microphone sensitivity
- Players can pick **Relaxed / Normal / Sensitive** on the Calibrate screen. These presets are in `sensitivity`, measured in semitones from the player's baseline:
  - `hoverLow` / `hoverHigh`: the hover band
  - `fullAt`: pitch that gives maximum climb
  - `hysteresis`: how "sticky" each zone boundary is
- `voice.minConfidence`: how sure the detector must be. Raise it if noise causes flapping; lower it for breathy voices.
- `voice.minRms`, `voice.gateRatio`: the adaptive noise gate.
- `voice.smoothing`, `voice.medianSize`, `voice.onFrames`: responsiveness versus stability.
- `voice.minHz` / `voice.maxHz`: detection range (65–1000 Hz).

### Audio
- `audio.music`, `audio.sfx`, `audio.voiceModeMusic`, `audio.voiceModeSfx`.

During voice play, the music switches to **noise-only percussion**: no bass and no melody, so it can't be mistaken for a voice. Sound effects keep playing at 85 % volume. While one of the game's own effects is sounding and the player is silent, a new voice has to be steady for about 130 ms before it counts. Effects are sweeps or fast-fading plinks, so they never pass that test; a real "Aaah" does. The long falling whistle becomes an unpitched whoosh in voice mode. The full melody plays in menus, on the game-over screen and in touch mode.

---

## Debug mode

Open the game with **`?debug=1`**. You can add `&seed=1234` to get the same obstacle sequence every time.

The panel shows:
- FPS, raw and smoothed frequency, confidence, RMS, noise floor and gate, baseline, semitone offset and zone, control strength, velocity, level, speed and seed.

The panel lets you:
- simulate a pitch (slider), silence, a mic dropout, or 4× louder input at the same pitch
- turn on invincibility and the collision overlay
- jump to score 5, 15, 30, 50, 75, 100 or 150
- preview the background through every time of day
- play every sound effect and every music state
- open the sprite preview (`tools/sprite-preview/`)

---

## Tests

```bash
node tests/voice-engine.test.mjs     # pitch accuracy, loudness independence, noise, octave errors, dropouts, latency
node tests/fairness.test.mjs         # 400 seeds × 260 gates reachability, bot runs at 3 screen sizes, calibration
# with a local server running, open:
#   http://localhost:8000/tests/music-interference.html
```

---

## Deploy / update on GitHub Pages

### First deployment
1. On GitHub, create a **public** repository named `pitch-please`, with no README.
2. Upload the *contents* of this folder so that `index.html` sits at the repository root. Either:
   - **GitHub Desktop:** File → Add local repository → choose this folder → Publish repository (or Commit + Push).
   - **Web upload:** open the empty repo → "uploading an existing file" → drag in everything inside the folder, including the `.nojekyll` file and the `js/`, `assets/`, `tools/` and `tests/` folders → Commit.
3. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)`** and Save.
4. Wait about a minute, then open `https://miguelsharky214-tech.github.io/pitch-please/`.

### Updates
Edit the files, then commit and push to `main` (GitHub Desktop: Commit → Push origin). GitHub Pages redeploys automatically within about a minute. If phones keep showing the old version, add `?v=2` to the link once.

### If you change sprite sheets
```bash
pip install pillow numpy scipy imagequant
python3 tools/prepare-assets/prepare.py    # slice + align → assets/
python3 tools/prepare-assets/compress.py   # palette-compress PNGs
```

---

## Credits
- Game design, code, procedural music and sound effects: original for this project.
- Character, obstacle and landscape art: supplied sprite sheets, cleaned and aligned by `tools/prepare-assets/prepare.py`.
- Font: Fredoka © The Fredoka Project Authors, SIL Open Font License 1.1 (`assets/fonts/OFL-LICENSE.txt`), self-hosted from the `@fontsource/fredoka` package.
