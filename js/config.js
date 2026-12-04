// =====================================================================
//  PITCH PLEASE!  —  central tuning file
//  Every important gameplay number lives here. Units:
//    u  = fraction of the portrait play-column WIDTH
//    v  = fraction of the playable HEIGHT (top of screen → ground)
//    s  = seconds
// =====================================================================

export const CONFIG = {
  version: '1.2.0',
  title: 'PITCH PLEASE!',
  tagline: 'Hum. Fly. Panic.',
  gameUrl: 'https://miguelsharky214-tech.github.io/pitch-please/',

  // ---------------- Layout ----------------
  layout: {
    referenceW: 390,
    referenceH: 844,
    maxPlayAspect: 0.6,      // play column width = min(viewportW, H * this)
    groundFrac: 0.14,        // grass strip below the playfield (holds the pitch meter)
    maxDpr: 2,
    lowPerfDpr: 1,
  },

  // ---------------- Nugget ----------------
  chicken: {
    xFrac: 0.25,             // horizontal position inside play column
    widthU: 0.145,           // visible width (13–16 % of play width)
    hitRadiusOfWidth: 0.30,  // collision radius as fraction of visible width
    startV: 0.42,
  },

  // ---------------- Physics (v/s) ----------------
  physics: {
    simDt: 1 / 120,
    maxAscent: 0.55,
    maxDescent: 0.48,
    normalDescent: 0.30,
    gentleDescent: 0.13,     // voiced but below baseline
    minAscentFrac: 0.16,     // ascent at the bottom of the FLY zone
    panicAfter: 0.7,         // s of silence before descent ramps to max
    accel: 11,               // 1/s — how quickly velocity reaches target
    hoverAccel: 16,          // stronger damping while hovering → stable
    touchAscentFrac: 0.78,
    voiceGrace: 0.22,        // s — gaps tolerated (the breaks between “bawk… bawk… bawk”)
    ceilingBounce: 0.25,
  },

  // ---------------- Voice engine ----------------
  voice: {
    minHz: 65,
    maxHz: 1000,
    fftSize: 2048,
    yinThreshold: 0.15,
    minConfidence: 0.80,     // 1 - CMNDF minimum
    minRms: 0.006,           // absolute floor for the noise gate
    gateRatio: 2.4,          // gate = noiseFloor * ratio
    noiseAdapt: 0.01,        // slow rise of the noise floor (~1.5 s time constant)
    maxNoiseFloor: 0.03,     // the gate can never rise above maxNoiseFloor × gateRatio
    medianSize: 3,
    smoothing: 0.55,         // EMA factor in semitone space (higher = snappier)
    onFrames: 2,             // consecutive voiced frames before "voiced"
    octaveTolerance: 0.7,    // semitones around an exact octave jump
    octaveConfirmFrames: 5,  // a real octave jump must persist this long
    selfNoiseGate: 2.5,      // gate multiplier while our own SFX play
    defaultBaselineHz: 180,
  },

  // Sensitivity presets — semitone boundaries relative to baseline.
  sensitivity: {
    relaxed:   { hoverLow: -3.0, hoverHigh: 2.6, fullAt: 9.0, hysteresis: 0.5 },
    normal:    { hoverLow: -2.5, hoverHigh: 2.0, fullAt: 7.0, hysteresis: 0.45 },
    sensitive: { hoverLow: -2.0, hoverHigh: 1.4, fullAt: 5.0, hysteresis: 0.35 },
  },

  calibration: {
    stableTime: 0.55,        // s of steady hum for automatic baseline
    stableSpread: 1.6,       // semitones max spread while "steady"
    manualStepTime: 1.1,
    stepTimeout: 7,
    autoHintAfter: 4.5,
  },

  // ---------------- World ----------------
  world: {
    practiceTime: 3.2,       // s from takeoff until the first gate reaches Nugget
    gateWidthU: 0.29,
    reactionTime: 0.28,      // s player reaction allowance (reachability)
    micLatency: 0.12,        // s assumed input latency (reachability)
    ascentUse: 0.62,         // fraction of max ascent a normal player sustains
    descentUse: 0.85,        // fraction of normal descent assumed
    safeTopV: 0.13,          // band centres are kept in [safeTop, safeBottom]
    safeBottomV: 0.80,
    minSafeBand: 0.15,       // smallest always-open band (v)
    recoveryEvery: 11,       // a relaxing gate every N gates
    nearMissPx: 0.55,        // fraction of hit radius counted as near miss
  },

  // ---------------- Difficulty (by obstacles passed) ----------------
  levels: [
    { name: 'BABY CHICKEN',      from: 0,   gap: 0.42, speed: 0.33, spacing: 1.00, maxDy: 0.12, types: ['static'] },
    { name: 'LEARNING TO FLY',   from: 6,   gap: 0.36, speed: 0.35, spacing: 0.95, maxDy: 0.22, types: ['static'], notes: true, alternate: true },
    { name: 'FARM MADNESS',      from: 16,  gap: 0.32, speed: 0.37, spacing: 0.92, maxDy: 0.28, types: ['static', 'moving', 'scarecrow'], notes: true, moveAmp: 0.035 },
    { name: 'CHICKEN PANIC',     from: 31,  gap: 0.29, speed: 0.39, spacing: 0.90, maxDy: 0.32, types: ['static', 'moving', 'scarecrow', 'windmill', 'swing'], notes: true, moveAmp: 0.04, patterns: true },
    { name: 'CERTIFIED SINGER',  from: 51,  gap: 0.27, speed: 0.41, spacing: 0.88, maxDy: 0.34, types: ['static', 'moving', 'scarecrow', 'windmill', 'swing'], notes: true, moveAmp: 0.055, patterns: true },
    { name: 'VOCAL ATHLETE',     from: 76,  gap: 0.25, speed: 0.43, spacing: 0.86, maxDy: 0.36, types: ['static', 'moving', 'scarecrow', 'windmill', 'swing'], notes: true, moveAmp: 0.05, patterns: true, combos: true },
    { name: 'CHICKEN LEGEND',    from: 101, gap: 0.25, speed: 0.46, spacing: 0.86, maxDy: 0.38, types: ['static', 'moving', 'scarecrow', 'windmill', 'swing'], notes: true, moveAmp: 0.05, patterns: true, combos: true },
    { name: 'ABSOLUTE MADNESS',  from: 151, gap: 0.24, speed: 0.48, spacing: 0.84, maxDy: 0.40, types: ['static', 'moving', 'scarecrow', 'windmill', 'swing'], notes: true, moveAmp: 0.05, patterns: true, combos: true, endless: true },
  ],
  endless: { gapMin: 0.225, speedMax: 0.52, rampScore: 120 }, // reached at 151+120

  // ---------------- Audio ----------------
  audio: {
    master: 0.9,
    music: 0.32,             // music sits under the effects
    sfx: 1.0,
    voiceModeMusic: 0.5,     // music multiplier during voice gameplay (percussion only)
    voiceModeSfx: 0.85,      // effects stay clearly audible while using the mic
    bpm: 112,
  },

  // ---------------- Animation ----------------
  anim: {
    hoverFps: 8, ascendFps: 12, highFps: 16, fallFps: 12,
    comicCooldown: 1.6,
    comicTypeCooldown: 3.5,
    impactFreeze: 0.12,
  },

  // Obstacle sprite geometry (fractions of the frame) used for collision.
  geometry: {
    hayGroundBodyFrac: 0.79,      // part of the ground bale above its grass
    windmill: { hubX: 0.5, hubY: 0.373, bladeR: 0.385, widthOfGate: 1.18,
                tower: [0.27, 0.42, 0.73, 0.97] },
    scarecrow: { widthOfGate: 1.05,
                 boxes: [[0.24, 0.08, 0.79, 0.46], [0.05, 0.49, 0.95, 0.66],
                         [0.33, 0.44, 0.67, 0.86], [0.45, 0.84, 0.55, 0.99]] },
    hitInset: 0.06,               // forgiving inset on hay columns (fraction of width)
  },
};

export const PALETTE = {
  skyTop: '#22D3EE', skyBottom: '#B9F6FF', cloud: '#FFF9E9',
  yellow: '#FFD52A', yellowHi: '#FFF29A', yellowShadow: '#F59B13', comb: '#FF414D',
  grass: '#91DC39', hills: '#49C99B', outline: '#351735', ivory: '#FFF8E7',
  gold: '#FFAA00', danger: '#FF3864', button: '#65D83A',
};

// Time-of-day palettes, keyed by score.
export const ENVIRONMENTS = [
  { from: 0,   name: 'Sunny farm morning',   skyTop: '#22D3EE', skyBottom: '#B9F6FF', tint: '#FFFFFF', glow: 0,    sun: 'sun',  stars: 0 },
  { from: 20,  name: 'Bright midday',        skyTop: '#1EC8F0', skyBottom: '#D4FBFF', tint: '#FFFFFF', glow: 0,    sun: 'sun',  stars: 0 },
  { from: 40,  name: 'Golden afternoon',     skyTop: '#4CC4E8', skyBottom: '#FFE7A8', tint: '#FFF0D0', glow: 0.15, sun: 'sun',  stars: 0 },
  { from: 60,  name: 'Sunset',               skyTop: '#7A6BD8', skyBottom: '#FF9E7A', tint: '#FFD2BE', glow: 0.25, sun: 'sun',  stars: 0.15 },
  { from: 80,  name: 'Purple twilight',      skyTop: '#3A2F7A', skyBottom: '#B36FB8', tint: '#C2B4E6', glow: 0.1,  sun: 'moon', stars: 0.6 },
  { from: 100, name: 'Moonlit countryside',  skyTop: '#141E4E', skyBottom: '#3D5C9A', tint: '#97A6DA', glow: 0,    sun: 'moon', stars: 1, fireflies: true },
];

export const ACHIEVEMENTS = [
  { at: 1, title: 'FIRST FLIGHT' },
  { at: 5, title: 'STILL ALIVE' },
  { at: 10, title: 'CHICKEN PILOT' },
  { at: 20, title: 'PROFESSIONAL HUMMER' },
  { at: 30, title: 'CERTIFIED SINGER' },
  { at: 50, title: 'VOCAL ATHLETE' },
  { at: 75, title: 'FEATHER MASTER' },
  { at: 100, title: 'CHICKEN LEGEND' },
  { at: 150, title: 'QUESTIONABLE TALENT' },
  { at: 200, title: 'THE CHOSEN CHICKEN' },
];

export const GAME_OVER_MESSAGES = [
  { max: 2, lines: ['That was a short flight.', 'Gravity wins again.', 'Have you considered walking?', "You're supposed to fly.", 'The chicken is disappointed.', 'Well, that happened.', 'Straight to the ground.', 'Technically, that was falling.'] },
  { max: 10, lines: ['Your neighbors heard that.', 'Interesting vocal technique.', 'Almost poultry in motion.', 'Your voice needs an update.', 'That was emotionally difficult.', 'Your microphone needs a break.', "Let's pretend nobody saw that."] },
  { max: 25, lines: ['Suspiciously talented.', 'The chicken believes in you.', 'Your vocal coach would be proud.', 'Getting dangerously good.', 'That was almost majestic.'] },
  { max: 50, lines: ['Professional chicken pilot.', 'Your neighbors are concerned.', 'Someone call a talent scout.', 'An unusual career choice.'] },
  { max: 100, lines: ['Absolutely unhinged.', 'Certified vocal athlete.', 'You were born for this.', 'The chicken owes you its life.'] },
  { max: Infinity, lines: ['Are you even human?', 'The chicken has chosen you.', 'Legendary poultry performance.', 'Your ancestors are confused.', 'Please accept this imaginary trophy.'] },
];

export const COMIC = {
  low: ['Bawk bawk...'],
  ascend: ['BAWK!'],
  high: ['BAAAWK!!'],
  fall: ['Uh-oh!'],
  near: ['PHEW!'],
  bonk: ['BONK!'],
  legend: ['LEGEND!'],
};
