// A floating cube you can grab with your hands. It knows positions on the screen, not cameras.

const COLORS = ['#ffb02e', '#ff5d5d', '#4fe08a', '#4cc3ff', '#ffe94a', '#c77dff'];
const INK = '#2a1038';
const PINCH_ON = .3, PINCH_OFF = .5; // thumb-to-index gap, compared with the size of the hand
const GRACE_MS = 250;                // you may close your hand a moment before touching the cube

// Each face: the direction it points, plus its own right and down directions.
const FACES = [
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]]
];

const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

// Rotations are 3 rows of 3 numbers.
const times = (A, B) => A.map(r => [0, 1, 2].map(c => r[0] * B[0][c] + r[1] * B[1][c] + r[2] * B[2][c]));
const flip = A => [0, 1, 2].map(c => A.map(r => r[c]));
const turn = (A, v) => A.map(r => dot(r, v));
function tidy(A) { // rounding errors slowly bend a rotation, this straightens it
  const x = unit(A[0]), z = unit(cross(x, A[1]));
  return [x, cross(z, x), z];
}
function spinBy([x, y, z]) { // a small turn around each axis
  const a = Math.hypot(x, y, z);
  if (a < 1e-6) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const [u, v, w] = [x / a, y / a, z / a], c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [[t * u * u + c, t * u * v - s * w, t * u * w + s * v],
    [t * u * v + s * w, t * v * v + c, t * v * w - s * u],
    [t * u * w - s * v, t * v * w + s * u, t * w * w + c]];
}

// Which way the palm is turned. world = dots in metres.
function palmTurn(world, mirrored) {
  const p = i => [mirrored ? -world[i].x : world[i].x, world[i].y, -world[i].z];
  const minus = (a, b) => a.map((v, i) => v - b[i]);
  const along = unit(minus(p(9), p(0))), out = unit(cross(along, minus(p(17), p(5))));
  return flip([along, out, cross(along, out)]);
}

export class Cube {
  constructor() { this.on = false; this.grips = new Map(); this.reset(innerWidth, innerHeight); }

  reset(w, h) {
    this.size = clamp(Math.min(w, h) * .2, 80, 170);
    this.pos = [w / 2, h * .42];
    this.vel = [0, 0];
    this.spin = [.0003, .0006, 0];
    this.rot = times(spinBy([-.45, 0, 0]), spinBy([0, .6, 0]));
    this.grips.clear();
    this.held = [];
    this.wasHeld = false;
    this.mood = 0;
  }

  near([x, y]) { return flat([x, y], this.pos) < this.size * .95; }

  // One hand's news. dots are on the screen; sure is false while the fingers are only a guess.
  hand(id, dots, world, fist, sure, mirrored, now) {
    let g = this.grips.get(id);
    if (!g) this.grips.set(id, g = { closed: false, holding: false, closedAt: -1e9 });
    g.at = [0, 1].map(k => (dots[4][k] + dots[8][k] + dots[5][k]) / 3);
    g.turn = palmTurn(world, mirrored);
    if (sure) {
      const size = Math.max(flat(dots[0], dots[9]), flat(dots[5], dots[17]) * 1.2) || 1;
      const closed = fist || flat(dots[4], dots[8]) / size < (g.closed ? PINCH_OFF : PINCH_ON);
      if (closed && !g.closed) g.closedAt = now;
      g.closed = closed;
    }
    if (!g.closed) this.#letGo(g);
    else if (!g.holding && now - g.closedAt < GRACE_MS && this.near(g.at)) this.#take(g);
  }

  // Dragging with a mouse or a finger on the glass.
  pointer(id, at) {
    let g = this.grips.get(id);
    if (!g && this.near(at)) { this.grips.set(id, g = { at }); this.#take(g); }
    if (g) g.at = at;
    return !!g;
  }

  drop(id) {
    const g = this.grips.get(id);
    if (g) this.#letGo(g);
    this.grips.delete(id);
  }

  #take(g) { g.holding = true; this.#regrip(); }
  #letGo(g) { if (g.holding) { g.holding = false; this.#regrip(); } }

  // Remember how things were when the grip changed, so the cube never jumps.
  #regrip() {
    this.held = [...this.grips.values()].filter(g => g.holding);
    const [a, b] = this.held;
    if (!a) return;
    const mid = b ? [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2] : a.at;
    this.start = {
      off: [this.pos[0] - mid[0], this.pos[1] - mid[1]], rot: this.rot, size: this.size, turn: a.turn,
      gap: b && Math.max(40, flat(a.at, b.at)), angle: b && Math.atan2(b.at[1] - a.at[1], b.at[0] - a.at[0])
    };
  }

  step(dt, w, h) {
    dt = Math.min(dt, 50);
    const [a, b] = this.held, before = [...this.pos];
    if (a) {
      const s = this.start, soft = 1 - Math.exp(-dt / 45);
      let mid = a.at, off = s.off, rot = s.rot;
      if (b) { // two hands: stretch it and turn it like a steering wheel
        mid = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2];
        const size = clamp(s.size * Math.max(40, flat(a.at, b.at)) / s.gap, 50, Math.min(w, h) * .6);
        this.size += (size - this.size) * soft;
        rot = times(spinBy([0, 0, Math.atan2(b.at[1] - a.at[1], b.at[0] - a.at[0]) - s.angle]), s.rot);
      } else if (a.turn && s.turn) {
        const by = times(a.turn, flip(s.turn));
        rot = times(by, s.rot);
        off = [by[0][0] * off[0] + by[0][1] * off[1], by[1][0] * off[0] + by[1][1] * off[1]];
      }
      this.pos = this.pos.map((v, k) => v + (mid[k] + off[k] - v) * soft);
      const softTurn = 1 - Math.exp(-dt / 80);
      this.rot = tidy(this.rot.map((r, i) => r.map((v, j) => v + (rot[i][j] - v) * softTurn)));
      if (dt > 0) this.vel = this.vel.map((v, k) => v * .7 + (this.pos[k] - before[k]) / dt * .3);
    } else {
      if (this.wasHeld) {
        const speed = Math.hypot(...this.vel), keep = speed > 2.2 ? 2.2 / speed : speed < .08 ? 0 : 1;
        this.vel = this.vel.map(v => v * keep);
        this.spin = [-this.vel[1] * .004, this.vel[0] * .004, 0];
      }
      const slow = Math.exp(-dt / 900);
      this.vel = this.vel.map(v => v * slow);
      this.spin = [this.spin[0] * slow, .0005 + (this.spin[1] - .0005) * slow, 0];
      this.pos = this.pos.map((v, k) => v + this.vel[k] * dt);
      this.rot = tidy(times(spinBy(this.spin.map(v => v * dt)), this.rot));
    }
    [w, h].forEach((edge, k) => { // bounce off the edges of the screen
      const r = Math.min(this.size * .6, edge / 2);
      if (this.pos[k] < r || this.pos[k] > edge - r) {
        this.pos[k] = clamp(this.pos[k], r, edge - r);
        this.vel[k] *= -.75;
      }
    });
    this.wasHeld = !!a;
    this.mood += ((a ? 1 : Math.hypot(...this.vel) > .35 ? 2 : 0) - this.mood) * (1 - Math.exp(-dt / 90));
  }

  draw(ctx) {
    const half = this.size / 2, eye = this.size * 4;
    const at = v => { // cube corner to screen
      const [x, y, z] = turn(this.rot, v).map(n => n * half), s = eye / (eye - z);
      return [this.pos[0] + x * s, this.pos[1] + y * s];
    };
    const path = pts => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); };
    const hover = [...this.grips.values()].some(g => !g.holding && this.near(g.at));
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    FACES.forEach(([n, r, d], i) => {
      const facing = turn(this.rot, n);
      if (facing[2] * eye <= half) return; // pointing away from us
      const on = (u, v) => at(n.map((c, k) => c + r[k] * u + d[k] * v));
      const corners = [on(-1, -1), on(1, -1), on(1, 1), on(-1, 1)];
      path(corners);
      ctx.closePath();
      ctx.fillStyle = COLORS[i];
      ctx.fill();
      const light = dot(facing, [-.35, -.7, .62]); // lamp up and to the left
      ctx.fillStyle = light > .5 ? `rgba(255,255,255,${(light - .5) * .5})` : `rgba(42,16,56,${(.5 - light) * .45})`;
      ctx.fill();
      ctx.strokeStyle = this.held.length || hover ? '#fff' : INK;
      ctx.lineWidth = this.size * (this.held.length ? .06 : .045);
      ctx.stroke();
      if (i === 0) this.#face(ctx, on, path);
    });
    ctx.restore();
  }

  // Calm smile, big grin when held, round "whoa" mouth when flying.
  #face(ctx, on, path) {
    const oval = (x, y, rx, ry, from = 0, to = Math.PI * 2) =>
      Array.from({ length: 19 }, (_, i) => { const a = from + (to - from) * i / 18; return on(x + Math.cos(a) * rx, y + Math.sin(a) * ry); });
    ctx.fillStyle = ctx.strokeStyle = INK;
    for (const x of [-.38, .38]) { path(oval(x, -.22, .11, .17)); ctx.fill(); }
    if (this.mood > 1.4) { path(oval(0, .38, .17, .22)); ctx.fill(); }
    else if (this.mood > .5) { path(oval(0, .18, .42, .42, 0, Math.PI)); ctx.closePath(); ctx.fill(); }
    else { ctx.lineWidth = this.size * .045; path(oval(0, .16, .34, .26, .25, Math.PI - .25)); ctx.stroke(); }
  }
}
