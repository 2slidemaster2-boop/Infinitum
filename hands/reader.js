// Turns 21 hand dots into "which fingers are up", and remembers fingers it can no longer see.
// No camera or page code in here, so it can be tested with plain numbers.

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
// Dot 0 is the wrist, then 4 dots per finger from knuckle to tip.
export const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

const HOLD_MS = 3000;     // how long a covered finger is remembered
const COAST_MS = 900;     // how long a whole lost hand is remembered
const SETTLE_MS = 120;    // a sign counts once it has held still this long
const JUMP_MS = 200;      // a finger that teleports has to stay there this long to be believed
const NOT_SKIN = .25;     // colour distance at which a finger looks covered

const clamp01 = x => Math.max(0, Math.min(1, x));
const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const dist = (a, b) => Math.hypot(...sub(a, b));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function bend(a, b, c) { // degrees that joint b is bent, 0 = straight
  const u = sub(b, a), v = sub(c, b);
  const cos = dot(u, v) / (Math.hypot(...u) * Math.hypot(...v) || 1);
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}

// How open each finger is, 0 (curled) to 1 (straight). w = the 21 dots in metres.
export function openness(w) {
  const palm = dist(w[0], w[9]) || 1;
  // The thumb is "out" when its tip sticks out past the index knuckle, sideways across the palm.
  const across = sub(w[5], w[17]);
  const out = dot(sub(w[4], w[5]), across) / (Math.hypot(...across) || 1) / palm;
  const open = [clamp01((out - .35) / .6 + .5)];
  for (let f = 1; f < 5; f++) {
    const [k, a, b, tip] = CHAINS[f];
    const curl = bend(w[k], w[a], w[b]) + bend(w[a], w[b], w[tip]);
    const reach = dist(w[tip], w[0]) / (dist(w[a], w[0]) || 1);
    open.push(Math.min(clamp01(1 - (curl - 20) / 130), clamp01((reach - .75) / .5)));
  }
  return open;
}

// Low when thumb and index tips meet in a ring. px = the 21 dots in picture pixels.
export function ringGap(px, indexOpen) {
  const size = Math.max(flat(px[0], px[9]), flat(px[5], px[17]) * 1.2) || 1;
  return flat(px[4], px[8]) / size + .5 * (indexOpen - .5);
}

/* ---------- colours, used to notice a covered finger ---------- */
const tone = ([r, g, b]) => { const s = r + g + b + 30; return [r / s * 6, g / s * 6, Math.log(s) * .5]; };
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const median = list => [0, 1, 2].map(i => list.map(c => c[i]).sort((a, b) => a - b)[list.length >> 1]);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Reads a few skin colours from a small copy of the picture. dots are in 0..1.
export function sampleColors({ data, width, height }, dots) {
  const at = (...weights) => {
    let x = 0, y = 0;
    for (const [i, w] of weights) { x += dots[i].x * w; y += dots[i].y * w; }
    x = Math.max(0, Math.min(width - 1, Math.floor(x * width)));
    y = Math.max(0, Math.min(height - 1, Math.floor(y * height)));
    const o = (y * width + x) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };
  const third = 1 / 3;
  return {
    palm: [at([0, .35], [9, .65]), at([0, third], [5, third], [17, third]), at([0, third], [5, third], [9, third]),
      at([0, third], [13, third], [17, third]), at([0, .2], [5, .2], [9, .2], [13, .2], [17, .2])],
    fingers: CHAINS.map(([, a, b, c]) => [at([a, 1]), at([a, .5], [b, .5]), at([b, 1]), at([b, .5], [c, .5]), at([b, .25], [c, .75])])
  };
}

/* ---------- remembers one hand from picture to picture ---------- */
export class HandReader {
  constructor() { this.reset(); }

  reset() {
    this.seen = -1e9;
    this.open = [0, 0, 0, 0, 0];
    this.up = [false, false, false, false, false];
    this.hidden = [false, false, false, false, false];
    this.hiddenSince = [0, 0, 0, 0, 0];
    this.jumpSince = [0, 0, 0, 0, 0];
    this.strandedSince = [0, 0, 0, 0, 0];
    this.raw = [0, 0, 0, 0, 0];
    this.skin = null;
    this.shape = null;   // last trusted dots of each finger, measured from the palm
    this.ring = false;
    this.pattern = this.waiting = null;
    this.waitingSince = 0;
    this.px = null;
    this.speed = [0, 0];
  }

  // world: dots in metres. px: dots in pixels. colors: from sampleColors, or null.
  update(world, px, colors, now) {
    const fresh = now - this.seen > COAST_MS;
    if (fresh) this.reset();
    const raw = openness(world);
    const covered = this.#covered(colors);

    for (let f = 0; f < 5; f++) {
      const far = !fresh && Math.abs(raw[f] - this.open[f]) > .4;
      const leapt = far && Math.abs(raw[f] - this.raw[f]) > .4; // in one picture, too fast for a real finger
      const nextToCovered = covered[f - 1] || covered[f + 1];
      if (!covered[f] || fresh) this.hiddenSince[f] = 0;
      else this.hiddenSince[f] ||= now;
      if (!far) this.jumpSince[f] = this.strandedSince[f] = 0;
      else {
        if (leapt) this.jumpSince[f] ||= now;
        this.strandedSince[f] ||= now;
      }

      const holdCover = this.hiddenSince[f] && now - this.hiddenSince[f] < HOLD_MS;
      // The dots of a covered finger, and of the finger beside it, often leap somewhere silly.
      const holdBeside = far && nextToCovered && now - this.strandedSince[f] < HOLD_MS;
      const holdJump = this.jumpSince[f] && now - this.jumpSince[f] < JUMP_MS;
      this.hidden[f] = !fresh && !!(holdCover || holdBeside);
      if (holdCover || holdBeside || holdJump) continue;
      this.open[f] = fresh ? raw[f] : this.open[f] + (raw[f] - this.open[f]) * .5;
      this.up[f] = this.open[f] > (this.up[f] && !fresh ? .42 : .55);
    }

    this.raw = raw;

    // Thumb and index have to be visible to change our mind about the ring.
    if (!this.hidden[0] && !this.hidden[1]) {
      const others = Math.min(this.open[2], this.open[3], this.open[4]);
      this.ring = ringGap(px, raw[1]) < (this.ring ? .78 : .64) && others > (this.ring ? .32 : .42);
    } else if (Math.min(this.open[2], this.open[3], this.open[4]) < .32) this.ring = false;

    this.#learnSkin(colors);
    this.#place(px, now);
    this.seen = now;
    this.#settle(now);
  }

  // No hand in this picture. Returns true while it is still being remembered.
  miss(now) {
    if (!this.px) return false;
    if (now - this.seen > COAST_MS) { this.reset(); return false; }
    const dt = Math.min(now - this.movedAt, 100);
    this.movedAt = now;
    this.speed = this.speed.map(v => v * Math.exp(-dt / 150));
    this.px = this.px.map(([x, y]) => [x + this.speed[0] * dt, y + this.speed[1] * dt]);
    this.hidden.fill(true);
    return true;
  }

  #covered(colors) {
    if (!colors || !this.skin) return [false, false, false, false, false];
    const { palm, fingers } = this.skin;
    const out = colors.fingers.map((list, f) =>
      list.map(tone).filter(c => Math.min(apart(c, palm), apart(c, fingers[f])) > NOT_SKIN).length >= 3);
    // Everything looks wrong at once: the light changed, so learn the colours again.
    if (out.every(Boolean) && apart(median(colors.palm.map(tone)), palm) > NOT_SKIN) {
      this.skin = null;
      out.fill(false);
    }
    return out;
  }

  #learnSkin(colors) {
    if (!colors) return;
    const palm = median(colors.palm.map(tone)), fingers = colors.fingers.map(l => median(l.map(tone)));
    if (!this.skin) { this.skin = { palm, fingers }; return; }
    if (apart(palm, this.skin.palm) < NOT_SKIN) this.skin.palm = mix(this.skin.palm, palm, .08);
    fingers.forEach((c, f) => {
      if (this.hidden[f]) return;
      // After the hold runs out, start over with whatever we see now.
      const lateHold = this.hiddenSince[f] > 0;
      this.skin.fingers[f] = lateHold ? c : mix(this.skin.fingers[f], c, .08);
      if (lateHold) this.hiddenSince[f] = 0;
    });
  }

  // Keeps visible fingers where they are and puts covered ones where they were on the palm.
  #place(px, now) {
    const [ox, oy] = px[0], ax = px[9][0] - ox, ay = px[9][1] - oy, len2 = ax * ax + ay * ay || 1;
    const dots = px.map(p => [...p]);
    this.shape ||= [];
    CHAINS.forEach((ids, f) => {
      if (this.hidden[f] && this.shape[f]) {
        ids.forEach((i, n) => {
          const [u, v] = this.shape[f][n];
          dots[i] = [ox + u * ax - v * ay, oy + u * ay + v * ax];
        });
      } else {
        this.shape[f] = ids.map(i => {
          const x = px[i][0] - ox, y = px[i][1] - oy;
          return [(x * ax + y * ay) / len2, (y * ax - x * ay) / len2];
        });
      }
    });
    if (this.px) {
      const dt = Math.max(8, now - this.movedAt);
      this.speed = [0, 1].map(k => this.speed[k] * .5 + (dots[0][k] - this.px[0][k]) / dt * .5);
    }
    this.px = dots;
    this.movedAt = now;
  }

  #settle(now) {
    const pattern = this.ring ? '00111' : this.up.map(Number).join('');
    const key = pattern + (this.ring ? ' ring' : '');
    if (key !== this.waiting) { this.waiting = key; this.waitingSince = now; }
    if (now - this.waitingSince >= SETTLE_MS) { this.pattern = pattern; this.isRing = this.ring; }
  }
}
