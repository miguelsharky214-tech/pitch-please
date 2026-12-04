// Vertical flight model. Pure & deterministic (fixed timestep), testable in Node.
// Positions are in v-units (0 = top of screen, 1 = ground).

import { CONFIG } from './config.js';

export const CMD = { FALL: 'fall', LOW: 'low', HOVER: 'hover', FLY: 'fly' };

export class FlightBody {
  constructor() { this.reset(CONFIG.chicken.startV); }
  reset(y) { this.y = y; this.prevY = y; this.vy = 0; this.silentTime = 0; this.target = 0; }

  /** Target vertical velocity (v/s, positive = down) for a command. */
  targetFor(cmd, strength, dt) {
    const P = CONFIG.physics;
    if (cmd === CMD.FALL) {
      this.silentTime += dt;
      const k = Math.min(1, Math.max(0, (this.silentTime - P.panicAfter) / 0.6));
      return P.normalDescent + (P.maxDescent - P.normalDescent) * k;
    }
    this.silentTime = 0;
    if (cmd === CMD.LOW) return P.gentleDescent;
    if (cmd === CMD.HOVER) return 0;
    return -(P.minAscentFrac + (1 - P.minAscentFrac) * Math.min(1, Math.max(0, strength))) * P.maxAscent;
  }

  step(cmd, strength, dt, topLimit = 0.03) {
    const P = CONFIG.physics;
    this.prevY = this.y;
    const target = this.targetFor(cmd, strength, dt);
    this.target = target;
    const k = cmd === CMD.HOVER ? P.hoverAccel : P.accel;
    this.vy += (target - this.vy) * Math.min(1, dt * k);
    this.y += this.vy * dt;
    if (this.y < topLimit) { this.y = topLimit; if (this.vy < 0) this.vy = Math.abs(this.vy) * P.ceilingBounce; return 'ceiling'; }
    return null;
  }
}

/** Convert a mapped voice reading to a flight command. */
export function voiceToCmd(mapped) {
  switch (mapped.zone) {
    case 'fly': return CMD.FLY;
    case 'hover': return CMD.HOVER;
    case 'low': return CMD.LOW;
    default: return CMD.FALL;
  }
}
