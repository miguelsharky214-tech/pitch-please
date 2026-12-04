// LocalStorage persistence (fails silently in private modes).
const KEY = 'pitch-please-v1';

const DEFAULTS = () => ({
  settings: { music: true, sfx: true, sensitivity: 'normal' },
  calibration: null, // { baselineHz, fullAt?, hoverHigh?, manual }
  stats: { bestVoice: 0, bestTouch: 0, gamesPlayed: 0, totalNotes: 0, bestNoteStreak: 0, nearMisses: 0 },
  achievements: [],
  lastMessage: '',
});

export const Store = {
  data: DEFAULTS(),
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw), def = DEFAULTS();
        this.data = { ...def, ...d, settings: { ...def.settings, ...d.settings }, stats: { ...def.stats, ...d.stats } };
      }
    } catch (e) { this.data = DEFAULTS(); }
    return this.data;
  },
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) {} },
  reset() { this.data = DEFAULTS(); this.save(); },
};
