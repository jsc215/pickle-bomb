// ─────────────────────────────────────────────
// roundRect polyfill for older browsers
// ─────────────────────────────────────────────
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = typeof r === 'number' ? r : Array.isArray(r) ? r[0] : 0;
    r = Math.min(r, w / 2, h / 2);
    this.beginPath();
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
    return this;
  };
}

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────
const CW = 1200;
const CH = 700;
const GRAVITY = 200; // px/s²
const MAX_POWER = 850; // px/s at power=100 (range ~900px at power 50, 45°)
const WIND_SCALE = 4; // px/s² per wind unit (max ~40px/s² vs gravity 200)
const EXPL_RADIUS = 46; // building destruction radius px
const HIT_RADIUS = 30; // player hit radius px
const TRAIL_LEN = 22;
const GROUND_Y = CH - 50;
const BALL_R = 9;

const BLDG_COLORS = [
  '#2D3748',
  '#1A202C',
  '#4A5568',
  '#1F3B5C',
  '#2C2C54',
  '#3D1A78',
  '#1A3C34',
  '#3D2B1F',
  '#4A2E04',
  '#2C3E50'
];

// ─────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────
const rInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function lighten(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((n & 0xff) + amt, 0, 255);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

// ─────────────────────────────────────────────
// WindSystem
// ─────────────────────────────────────────────
class WindSystem {
  constructor() {
    this.speed = 0;
    this.dir = 1;
  }

  randomize(max = 12) {
    this.speed = Math.random() * max;
    this.dir = Math.random() < 0.5 ? 1 : -1;
  }

  accel() {
    return this.dir * this.speed * WIND_SCALE;
  }

  label() {
    const arr = this.dir > 0 ? '→' : '←';
    return `WIND  ${this.speed.toFixed(1)}  ${arr}`;
  }
}

// ─────────────────────────────────────────────
// City
// ─────────────────────────────────────────────
class City {
  constructor() {
    this.buildings = [];
    this.p1Bldg = null;
    this.p2Bldg = null;

    this.cityC = document.createElement('canvas');
    this.cityC.width = CW;
    this.cityC.height = CH;
    this.cityX = this.cityC.getContext('2d');

    this.maskC = document.createElement('canvas');
    this.maskC.width = CW;
    this.maskC.height = CH;
    this.maskX = this.maskC.getContext('2d');
  }

  generate() {
    this.buildings = [];
    this.collapsed = new Set();
    let x = 0;
    while (x < CW) {
      const w = rInt(58, 112);
      const gap = rInt(4, 12);
      const c = 1 - Math.abs(x / CW - 0.5) * 2; // 0=edge, 1=center
      const base = 80 + c * 310;
      const h = clamp(base + rInt(-80, 90), 70, GROUND_Y - 25);
      const color = pick(BLDG_COLORS);

      this.buildings.push({
        x,
        y: GROUND_Y - h,
        w,
        h,
        color,
        accent: lighten(color, 22),
        wins: this._wins(x, GROUND_Y - h, w, h),
        roof: pick(['flat', 'flat', 'flat', 'antenna', 'tank', 'hvac'])
      });

      x += w + gap;
      if (x >= CW) break;
    }

    this.p1Bldg = this._tallestIn(0, CW * 0.27);
    this.p2Bldg = this._tallestIn(CW * 0.73, CW);

    this._render();
  }

  _tallestIn(minX, maxX) {
    let best = null;
    for (const b of this.buildings) {
      const cx = b.x + b.w / 2;
      if (cx >= minX && cx <= maxX && (!best || b.h > best.h)) best = b;
    }
    return best || this.buildings[0];
  }

  _wins(bx, by, bw, bh) {
    const ws = [],
      ww = 8,
      wh = 11,
      px = 8,
      py = 14,
      gx = 14,
      gy = 18;
    for (let wx = bx + px; wx + ww < bx + bw - px; wx += gx)
      for (let wy = by + py; wy + wh < by + bh - py; wy += gy)
        ws.push({
          x: wx,
          y: wy,
          w: ww,
          h: wh,
          lit: Math.random() < 0.65,
          col: pick(['#FFE566', '#FFF0A0', '#FFCC44', '#E8F4FF', '#FFD700'])
        });
    return ws;
  }

  _render() {
    const cx = this.cityX,
      mx = this.maskX;
    cx.clearRect(0, 0, CW, CH);
    mx.clearRect(0, 0, CW, CH);

    // Ground strip
    cx.fillStyle = '#181818';
    cx.fillRect(0, GROUND_Y, CW, CH - GROUND_Y);
    cx.fillStyle = '#282828';
    cx.fillRect(0, GROUND_Y, CW, 3);

    // Mask: ground solid
    mx.fillStyle = '#fff';
    mx.fillRect(0, GROUND_Y, CW, CH - GROUND_Y);

    for (const b of this.buildings) {
      this._drawBuilding(cx, b);
      mx.fillStyle = '#fff';
      mx.fillRect(b.x, b.y, b.w, b.h);
    }
  }

  _drawBuilding(ctx, b) {
    // Body gradient
    const grad = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0);
    grad.addColorStop(0, b.color);
    grad.addColorStop(0.5, lighten(b.color, 12));
    grad.addColorStop(1, b.color);
    ctx.fillStyle = grad;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    // Top edge
    ctx.fillStyle = b.accent;
    ctx.fillRect(b.x, b.y, b.w, 3);

    // Right shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(b.x + b.w - 5, b.y, 5, b.h);

    // Windows
    for (const w of b.wins) {
      if (w.lit) {
        ctx.fillStyle = w.col;
        ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.fillStyle = 'rgba(255,210,80,0.08)';
        ctx.fillRect(w.x - 1, w.y - 1, w.w + 2, w.h + 2);
      } else {
        ctx.fillStyle = 'rgba(10,10,30,0.85)';
        ctx.fillRect(w.x, w.y, w.w, w.h);
      }
    }

    // Rooftop detail
    this._drawRoof(ctx, b);
  }

  _drawRoof(ctx, b) {
    const mid = b.x + b.w / 2;
    if (b.roof === 'antenna') {
      ctx.strokeStyle = '#777';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mid, b.y);
      ctx.lineTo(mid, b.y - 28);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mid - 7, b.y - 20);
      ctx.lineTo(mid + 7, b.y - 20);
      ctx.stroke();
      ctx.lineWidth = 1;
    } else if (b.roof === 'tank') {
      ctx.fillStyle = '#555';
      ctx.beginPath();
      ctx.roundRect(mid - 11, b.y - 17, 22, 17, 4);
      ctx.fill();
      ctx.fillStyle = '#777';
      ctx.fillRect(mid - 9, b.y - 17, 18, 4);
    } else if (b.roof === 'hvac') {
      ctx.fillStyle = '#484848';
      ctx.fillRect(b.x + 5, b.y - 11, 20, 11);
      ctx.fillRect(b.x + b.w - 26, b.y - 9, 20, 9);
      ctx.strokeStyle = '#666';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 5, b.y - 11, 20, 11);
      ctx.lineWidth = 1;
    }
  }

  isSolid(x, y) {
    if (x < 0 || x >= CW || y < 0 || y >= CH) return false;
    const ix = Math.round(x);
    const iy = Math.round(y);
    return this.maskX.getImageData(ix, iy, 1, 1).data[3] > 128;
  }

  destroyAt(cx, cy) {
    // Punch hole in city canvas
    this.cityX.globalCompositeOperation = 'destination-out';
    this.cityX.beginPath();
    this.cityX.arc(cx, cy, EXPL_RADIUS, 0, Math.PI * 2);
    this.cityX.fill();
    this.cityX.globalCompositeOperation = 'source-over';
    // Scorch ring
    const g = this.cityX.createRadialGradient(
      cx,
      cy,
      EXPL_RADIUS * 0.65,
      cx,
      cy,
      EXPL_RADIUS * 1.15
    );
    g.addColorStop(0, 'rgba(90,30,0,0.75)');
    g.addColorStop(1, 'rgba(90,30,0,0)');
    this.cityX.fillStyle = g;
    this.cityX.beginPath();
    this.cityX.arc(cx, cy, EXPL_RADIUS * 1.15, 0, Math.PI * 2);
    this.cityX.fill();
    // Punch mask
    this.maskX.globalCompositeOperation = 'destination-out';
    this.maskX.beginPath();
    this.maskX.arc(cx, cy, EXPL_RADIUS, 0, Math.PI * 2);
    this.maskX.fill();
    this.maskX.globalCompositeOperation = 'source-over';
    // Return any newly collapsed buildings
    return this._checkCollapses(cx);
  }

  // Returns buildings that just collapsed due to base destruction
  _checkCollapses(nearX) {
    const newly = [];
    for (const b of this.buildings) {
      if (this.collapsed.has(b)) continue;
      if (Math.abs(b.x + b.w / 2 - nearX) > b.w + EXPL_RADIUS + 10) continue;
      if (this._isBaseGone(b)) {
        this.collapsed.add(b);
        this._clearBuilding(b);
        newly.push(b);
      }
    }
    return newly;
  }

  // True when the bottom strip of a building is essentially destroyed
  _isBaseGone(b) {
    const baseY = b.y + b.h - 8;
    const steps = 8;
    let solid = 0;
    for (let i = 0; i < steps; i++) {
      const sx = b.x + (b.w * (i + 0.5)) / steps;
      if (this.isSolid(sx, baseY)) solid++;
    }
    return solid <= 1; // ≤12.5% solid → collapse
  }

  _clearBuilding(b) {
    this.cityX.clearRect(b.x - 2, b.y - 30, b.w + 4, b.h + 32);
    this.maskX.clearRect(b.x - 2, b.y - 30, b.w + 4, b.h + 32);
  }

  draw(ctx) {
    ctx.drawImage(this.cityC, 0, 0);
  }
}

// ─────────────────────────────────────────────
// Player sprite
// ─────────────────────────────────────────────
class Player {
  constructor(idx, bldg) {
    this.idx = idx;
    this.bldg = bldg;
    this.x = bldg.x + bldg.w / 2;
    this.y = bldg.y;
    this.isHit = false;
    this.flash = 0;

    this.c =
      idx === 0
        ? {
            shorts: '#1E3A8A',
            shirt: '#3B82F6',
            skin: '#FBBF24',
            paddle: '#22C55E',
            hair: '#3B2007'
          }
        : {
            shorts: '#7F1D1D',
            shirt: '#EF4444',
            skin: '#FBBF24',
            paddle: '#F59E0B',
            hair: '#1A1A1A'
          };
  }

  launchPos() {
    const dir = this.idx === 0 ? 1 : -1;
    return { x: this.x + dir * 30, y: this.y - 36 };
  }

  hitCenter() {
    return { x: this.x, y: this.y - 36 };
  }

  update(dt) {
    if (this.flash > 0) this.flash -= dt;
  }

  draw(ctx) {
    if (this.isHit) return;
    const { x, y, c } = this;

    ctx.save();
    ctx.translate(x, y);
    if (this.idx === 1) ctx.scale(-1, 1);

    // Shoes
    ctx.fillStyle = '#111';
    ctx.fillRect(-9, -5, 9, 5);
    ctx.fillRect(1, -5, 9, 5);

    // Legs / shorts
    ctx.fillStyle = c.shorts;
    ctx.fillRect(-7, -30, 6, 25);
    ctx.fillRect(2, -30, 6, 25);

    // Body
    ctx.fillStyle = c.shirt;
    ctx.beginPath();
    ctx.roundRect(-10, -54, 20, 27, 3);
    ctx.fill();

    // Head
    ctx.fillStyle = c.skin;
    ctx.beginPath();
    ctx.arc(0, -62, 11, 0, Math.PI * 2);
    ctx.fill();

    // Hair
    ctx.fillStyle = c.hair;
    ctx.beginPath();
    ctx.ellipse(0, -69, 10, 6, 0, Math.PI, 0);
    ctx.fill();

    // Eye (on the side facing right)
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(5, -62, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Mouth smile
    ctx.strokeStyle = '#8B4513';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(3, -58, 3, 0.1, Math.PI - 0.1);
    ctx.stroke();

    // Arm (right side)
    ctx.strokeStyle = c.skin;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, -46);
    ctx.lineTo(24, -38);
    ctx.stroke();

    // Paddle
    ctx.save();
    ctx.translate(28, -34);
    ctx.rotate(-0.4);

    // Handle
    ctx.fillStyle = '#8B6914';
    ctx.fillRect(-3, 10, 6, 16);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-3, 11 + i * 4);
      ctx.lineTo(3, 11 + i * 4);
      ctx.stroke();
    }

    // Face
    ctx.fillStyle = c.paddle;
    ctx.beginPath();
    ctx.roundRect(-10, -15, 20, 27, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-10, -15, 20, 27);

    // Holes on paddle
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    const hpos = [
      [-4, -10],
      [0, -10],
      [4, -10],
      [-4, -4],
      [0, -4],
      [4, -4],
      [-4, 2],
      [0, 2],
      [4, 2],
      [-4, 8],
      [0, 8],
      [4, 8]
    ];
    for (const [hx, hy] of hpos) {
      ctx.beginPath();
      ctx.arc(hx, hy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Flash ring when hit
    if (this.flash > 0) {
      ctx.globalAlpha = this.flash * 2;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -35, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}

// ─────────────────────────────────────────────
// Ball (pickleball)
// ─────────────────────────────────────────────
class Ball {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.active = false;
    this.trail = [];
    this.rot = 0;
  }

  launch(sx, sy, angleDeg, power, playerIdx) {
    const rad = (angleDeg * Math.PI) / 180;
    const v = (power / 100) * MAX_POWER;
    const dir = playerIdx === 0 ? 1 : -1;
    this.x = sx;
    this.y = sy;
    this.vx = dir * Math.cos(rad) * v;
    this.vy = -Math.sin(rad) * v;
    this.active = true;
    this.trail = [];
    this.rot = 0;
  }

  update(dt, windAccel) {
    if (!this.active) return;
    dt = Math.min(dt, 0.05);
    const speed = Math.hypot(this.vx, this.vy);
    const steps = Math.max(1, Math.ceil((speed * dt) / 80));
    const sub = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.trail.push({ x: this.x, y: this.y });
      if (this.trail.length > TRAIL_LEN) this.trail.shift();
      this.vx += windAccel * sub;
      this.vy += GRAVITY * sub;
      this.x += this.vx * sub;
      this.y += this.vy * sub;
      this.rot += 0.12;
    }
  }

  oob() {
    return this.y > CH + 60 || this.x < -120 || this.x > CW + 120;
  }

  draw(ctx) {
    if (!this.active) return;

    // Trail
    for (let i = 0; i < this.trail.length; i++) {
      const t = this.trail[i];
      const a = (i / this.trail.length) * 0.35;
      const r = BALL_R * 0.55 * (i / this.trail.length);
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(200,224,0,${a})`;
      ctx.fill();
    }

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);

    // Main sphere
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = '#C8E000';
    ctx.fill();
    ctx.strokeStyle = '#9DB800';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Holes
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    const holes = [
      [-3, -4],
      [0, -5],
      [3, -4],
      [-5, 0],
      [5, 0],
      [-3, 4],
      [0, 5],
      [3, 4]
    ];
    for (const [hx, hy] of holes) {
      ctx.beginPath();
      ctx.arc(hx, hy, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Highlight
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.beginPath();
    ctx.arc(-3, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

// ─────────────────────────────────────────────
// Explosion
// ─────────────────────────────────────────────
class Explosion {
  constructor(cx, cy, type) {
    this.cx = cx;
    this.cy = cy;
    this.dead = false;
    this.sw = { r: 0, max: type === 'player' ? 90 : 70, a: 1 };

    const n = type === 'player' ? 65 : 42;
    const cols =
      type === 'player'
        ? ['#FF6B00', '#FFCD00', '#ffffff', '#FF2200', '#FF8800', '#FFEE44']
        : ['#FF6B00', '#FFCD00', '#999', '#bbb', '#FF4400', '#cc8800'];

    this.parts = Array.from({ length: n }, () => {
      const a = Math.random() * Math.PI * 2;
      const s = 90 + Math.random() * 380;
      const lt = 0.55 + Math.random() * 0.85;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - (type === 'player' ? 110 : 60),
        r: 2 + Math.random() * 5,
        col: pick(cols),
        a: 1,
        lt,
        age: 0
      };
    });
  }

  update(dt) {
    this.sw.r += 220 * dt;
    this.sw.a = Math.max(0, 1 - this.sw.r / this.sw.max);

    for (const p of this.parts) {
      p.age += dt;
      p.vx *= Math.pow(0.975, dt * 60);
      p.vy += GRAVITY * 0.45 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a = Math.max(0, 1 - p.age / p.lt);
      p.r *= Math.pow(0.983, dt * 60);
    }

    if (this.parts.every((p) => p.a <= 0) && this.sw.a <= 0) this.dead = true;
  }

  draw(ctx) {
    const { sw } = this;
    if (sw.a > 0) {
      ctx.save();
      ctx.globalAlpha = sw.a * 0.75;
      ctx.strokeStyle = '#FFCD00';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of this.parts) {
      if (p.a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

class ExplosionMgr {
  constructor() {
    this.list = [];
    this.onDone = null;
    this._pending = false;
  }

  add(cx, cy, type) {
    this.list.push(new Explosion(cx, cy, type));
    this._pending = true;
  }

  update(dt) {
    for (const e of this.list) e.update(dt);
    this.list = this.list.filter((e) => !e.dead);
    if (this._pending && this.list.length === 0) {
      this._pending = false;
      this.onDone?.();
    }
  }

  draw(ctx) {
    for (const e of this.list) e.draw(ctx);
  }
  active() {
    return this.list.length > 0;
  }
}

// ─────────────────────────────────────────────
// Stars
// ─────────────────────────────────────────────
function makeStars(n) {
  return Array.from({ length: n }, () => ({
    x: Math.random() * CW,
    y: Math.random() * CH * 0.52,
    r: Math.random() * 1.6 + 0.2,
    a: 0.3 + Math.random() * 0.7,
    tw: Math.random() * Math.PI * 2,
    sp: 0.6 + Math.random() * 1.8
  }));
}

// ─────────────────────────────────────────────
// Debris (building collapse chunks)
// ─────────────────────────────────────────────
class Debris {
  constructor(b) {
    this.dead = false;
    const cols = [b.color, b.accent, '#888', '#aaa', '#555', '#666'];
    this.chunks = Array.from({ length: 28 }, () => ({
      x: b.x + Math.random() * b.w,
      y: b.y + Math.random() * b.h * 0.6,
      w: 5 + Math.random() * 18,
      h: 4 + Math.random() * 12,
      vx: (Math.random() - 0.5) * 90,
      vy: -60 - Math.random() * 200,
      rot: Math.random() * Math.PI,
      rotV: (Math.random() - 0.5) * 6,
      col: pick(cols),
      a: 1
    }));
  }

  update(dt) {
    let alive = 0;
    for (const c of this.chunks) {
      if (c.a <= 0) continue;
      c.vy += GRAVITY * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.rotV * dt;
      if (c.y > GROUND_Y + 10) c.a = Math.max(0, c.a - dt * 1.8);
      if (c.a > 0) alive++;
    }
    if (alive === 0) this.dead = true;
  }

  draw(ctx) {
    for (const c of this.chunks) {
      if (c.a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = c.a;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.col;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
  }
}

// ─────────────────────────────────────────────
// AI Player
// ─────────────────────────────────────────────
class AIPlayer {
  constructor(diff) {
    this.spread = { easy: 30, medium: 12, hard: 3 }[diff];
  }

  shot(pidx, players, wind) {
    const src = players[pidx].launchPos();
    const tgt = players[1 - pidx].hitCenter();
    const wa = wind.accel();

    let bAngle = 45,
      bPower = 60,
      bDist = Infinity;

    for (let power = 35; power <= 95; power += 5) {
      for (let angle = 5; angle <= 85; angle += 2) {
        const d = this._sim(src, tgt, angle, power, pidx, wa);
        if (d < bDist) {
          bDist = d;
          bAngle = angle;
          bPower = power;
        }
      }
    }

    const sp = this.spread;
    return {
      angle: clamp(bAngle + (Math.random() - 0.5) * 2 * sp, 1, 89),
      power: clamp(bPower + (Math.random() - 0.5) * 2 * sp, 1, 100)
    };
  }

  _sim(src, tgt, angleDeg, power, pidx, wa) {
    const rad = (angleDeg * Math.PI) / 180;
    const v = (power / 100) * MAX_POWER;
    const dir = pidx === 0 ? 1 : -1;
    let x = src.x,
      y = src.y;
    let vx = dir * Math.cos(rad) * v,
      vy = -Math.sin(rad) * v;
    const dt = 0.018;
    let minD = Infinity;
    for (let i = 0; i < 600; i++) {
      vx += wa * dt;
      vy += GRAVITY * dt;
      x += vx * dt;
      y += vy * dt;
      if (y > CH || x < -60 || x > CW + 60) break;
      minD = Math.min(minD, dist(x, y, tgt.x, tgt.y));
    }
    return minD;
  }
}

// ─────────────────────────────────────────────
// Game
// ─────────────────────────────────────────────
class Game {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.city = new City();
    this.players = [];
    this.ball = new Ball();
    this.explMgr = new ExplosionMgr();
    this.wind = new WindSystem();
    this.stars = makeStars(90);
    this.starT = 0;

    this.state = 'MENU';
    this.activeP = 0;
    this.scores = [0, 0];
    this.scoreLimit = 3;
    this.mode = '2p';
    this.names = ['Player 1', 'Player 2'];
    this.ai = null;
    this._missTimer = null;

    this.prevAngle = 45;
    this.prevPower = 50;
    this.lastTs = 0;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.debris = [];
    this.shotsFired = [0, 0];
    this._scored = false;
    this.maxWind = 12;

    this.explMgr.onDone = () => this._afterExplosion();
    this._setupUI();
    requestAnimationFrame((ts) => this._loop(ts));
  }

  // ── UI wiring ──────────────────────────────
  _setupUI() {
    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.mode = btn.dataset.mode;
        document.getElementById('p2-group').style.opacity = this.mode === '2p' ? '1' : '0.45';
      });
    });

    document.querySelectorAll('[data-limit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-limit]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.scoreLimit = parseInt(btn.dataset.limit);
      });
    });

    document.getElementById('start-btn').addEventListener('click', () => {
      this.names[0] = document.getElementById('p1-name').value.trim() || 'Player 1';
      this.names[1] =
        this.mode === '2p'
          ? document.getElementById('p2-name').value.trim() || 'Player 2'
          : `AI(${this.mode[0].toUpperCase() + this.mode.slice(1)})`;
      this._startGame();
    });

    const aSlider = document.getElementById('angle-slider');
    const pSlider = document.getElementById('power-slider');
    aSlider.addEventListener('input', () => {
      document.getElementById('angle-val').textContent = aSlider.value;
      this.prevAngle = parseInt(aSlider.value);
    });
    pSlider.addEventListener('input', () => {
      document.getElementById('power-val').textContent = pSlider.value;
      this.prevPower = parseInt(pSlider.value);
    });

    document.getElementById('fire-btn').addEventListener('click', () => this._fire());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.state === 'INPUT') this._fire();
    });

    document.getElementById('play-again-btn').addEventListener('click', () => {
      document.getElementById('win-overlay').classList.remove('visible');
      document.getElementById('menu-overlay').style.display = 'flex';
      this.state = 'MENU';
    });
  }

  // ── Game start ─────────────────────────────
  _startGame() {
    clearTimeout(this._missTimer);
    document.getElementById('menu-overlay').style.display = 'none';
    document.getElementById('win-overlay').classList.remove('visible');

    this.scores = [0, 0];
    this.shotsFired = [0, 0];
    this.activeP = 0;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.debris = [];
    this._scored = false;
    // Wind strength scales with difficulty
    this.maxWind = { '2p': 12, easy: 7, medium: 12, hard: 20 }[this.mode] ?? 12;
    this.wind.randomize(this.maxWind);
    this.city.generate();

    this.players = [new Player(0, this.city.p1Bldg), new Player(1, this.city.p2Bldg)];
    this.ai = this.mode !== '2p' ? new AIPlayer(this.mode) : null;
    this.ball.reset();

    this._resetSliders();
    this.state = 'INPUT';
    this._showInput();
  }

  _resetSliders() {
    document.getElementById('angle-slider').value = '45';
    document.getElementById('power-slider').value = '50';
    document.getElementById('angle-val').textContent = '45';
    document.getElementById('power-val').textContent = '50';
    this.prevAngle = 45;
    this.prevPower = 50;
  }

  // ── Input panel ────────────────────────────
  _showInput() {
    const panel = document.getElementById('input-panel');
    panel.classList.add('visible');
    document.getElementById('player-label').textContent = `${this.names[this.activeP]}'s Turn`;

    const isAI = this.ai && this.activeP === 1;
    document.getElementById('fire-btn').style.display = isAI ? 'none' : 'block';
    document.getElementById('ai-thinking').style.display = isAI ? 'block' : 'none';
    document.getElementById('angle-slider').disabled = isAI;
    document.getElementById('power-slider').disabled = isAI;

    if (isAI) setTimeout(() => this._aiShoot(), 900 + Math.random() * 600);
  }

  _hideInput() {
    document.getElementById('input-panel').classList.remove('visible');
  }

  _aiShoot() {
    if (this.state !== 'INPUT') return;
    const s = this.ai.shot(this.activeP, this.players, this.wind);
    document.getElementById('angle-slider').value = Math.round(s.angle);
    document.getElementById('power-slider').value = Math.round(s.power);
    document.getElementById('angle-val').textContent = Math.round(s.angle);
    document.getElementById('power-val').textContent = Math.round(s.power);
    this.prevAngle = s.angle;
    this.prevPower = s.power;
    this._fire();
  }

  _fire() {
    if (this.state !== 'INPUT') return;
    const angle = parseInt(document.getElementById('angle-slider').value);
    const power = parseInt(document.getElementById('power-slider').value);
    const lp = this.players[this.activeP].launchPos();
    this.ball.launch(lp.x, lp.y, angle, power, this.activeP);
    this.shotsFired[this.activeP]++;
    this.state = 'FLIGHT';
    this._hideInput();
  }

  // ── Collision ──────────────────────────────
  _checkCollisions() {
    const { x: bx, y: by } = this.ball;

    // Player hit
    for (let i = 0; i < 2; i++) {
      if (i === this.activeP) continue;
      const p = this.players[i];
      const hc = p.hitCenter();
      if (!p.isHit && dist(bx, by, hc.x, hc.y) < HIT_RADIUS) {
        this._onPlayerHit(i, bx, by);
        return;
      }
    }

    // Building (multi-point to avoid tunneling)
    const pts = [
      [bx, by],
      [bx, by + BALL_R],
      [bx - BALL_R, by],
      [bx + BALL_R, by]
    ];
    for (const [px, py] of pts) {
      if (this.city.isSolid(px, py)) {
        this._onBuildingHit(bx, by);
        return;
      }
    }

    // Out of bounds
    if (this.ball.oob()) this._onMiss();
  }

  _onPlayerHit(pidx, ex, ey) {
    this.ball.active = false;
    this.state = 'EXPLODING';
    const collapsed = this.city.destroyAt(ex, ey);
    this._handleCollapsed(collapsed);
    this.explMgr.add(ex, ey, 'player');
    this.players[pidx].isHit = true;
    this.players[pidx].flash = 0.5;
    this.scores[this.activeP]++;
    this._scored = true;
    this._msg(`${this.names[this.activeP]} SCORES!`);
  }

  _onBuildingHit(ex, ey) {
    this.ball.active = false;
    this.state = 'EXPLODING';
    const collapsed = this.city.destroyAt(ex, ey);
    this._handleCollapsed(collapsed);
    this.explMgr.add(ex, ey, 'building');
  }

  _handleCollapsed(list) {
    for (const b of list) {
      this.debris.push(new Debris(b));
      // If a player was standing on this building, drop them to ground
      for (const p of this.players) {
        if (p.bldg === b && !p.isHit) p.y = GROUND_Y;
      }
    }
  }

  _onMiss() {
    this.ball.active = false;
    this.state = 'WAITING';
    this._msg('Miss!');
    this._missTimer = setTimeout(() => {
      if (this.state === 'WAITING') this._nextTurn();
    }, 1000);
  }

  _afterExplosion() {
    for (let i = 0; i < 2; i++) {
      if (this.scores[i] >= this.scoreLimit) {
        this._showWin(i);
        return;
      }
    }
    this._nextTurn();
  }

  _nextTurn() {
    this.activeP = 1 - this.activeP;
    for (const p of this.players) p.isHit = false;
    if (this._scored) {
      this.wind.randomize(this.maxWind);
      this._scored = false;
    }
    this.ball.reset();
    this._resetSliders();
    this.state = 'INPUT';
    this._showInput();
  }

  _showWin(pidx) {
    this.state = 'WIN';
    const lidx = 1 - pidx;
    document.getElementById('win-title').textContent = 'VICTORY!';
    document.getElementById('win-subtitle').innerHTML =
      `${this.names[pidx]} wins  ${this.scores[pidx]}–${this.scores[lidx]}` +
      `<br><span style="font-size:14px;color:#aaa">` +
      `${this.names[pidx]}: ${this.shotsFired[pidx]} shots &nbsp;|&nbsp; ` +
      `${this.names[lidx]}: ${this.shotsFired[lidx]} shots</span>`;
    document.getElementById('win-overlay').classList.add('visible');
  }

  _msg(text) {
    const el = document.getElementById('msg');
    el.textContent = text;
    el.classList.add('visible');
    setTimeout(() => el.classList.remove('visible'), 1600);
  }

  // ── Loop ───────────────────────────────────
  _loop(ts) {
    const dt = Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    this._update(dt);
    this._render(ts);
    requestAnimationFrame((t) => this._loop(t));
  }

  _update(dt) {
    this.starT += dt;
    for (const p of this.players) p.update(dt);
    if (this.state === 'FLIGHT') {
      this.ball.update(dt, this.wind.accel());
      this._checkCollisions();
    }
    this.explMgr.update(dt);

    // Debris
    for (const d of this.debris) d.update(dt);
    this.debris = this.debris.filter((d) => !d.dead);

    // Zoom: pull back when ball rises above canvas so arc stays visible
    const TOP_MARGIN = 80;
    if (this.ball.active && this.ball.y < TOP_MARGIN) {
      const needed = (CH - TOP_MARGIN) / (CH - this.ball.y);
      this.zoomTarget = Math.max(0.38, needed);
    } else {
      this.zoomTarget = 1.0;
    }
    this.zoom += (this.zoomTarget - this.zoom) * 0.1;
  }

  // ── Render ─────────────────────────────────
  _render(ts) {
    const ctx = this.ctx;

    // Sky fills full canvas at 1:1 — always covers background
    const sky = ctx.createLinearGradient(0, 0, 0, CH);
    sky.addColorStop(0, '#060616');
    sky.addColorStop(0.32, '#0D1B4A');
    sky.addColorStop(0.68, '#9B2226');
    sky.addColorStop(0.84, '#CA6702');
    sky.addColorStop(1, '#FBBF24');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, CW, CH);
    this._drawStars(ctx);

    // Game world — optionally zoomed out to keep ball visible
    ctx.save();
    if (this.zoom < 0.998) {
      // Pivot at bottom of canvas so city stays grounded
      ctx.transform(this.zoom, 0, 0, this.zoom, 0, CH * (1 - this.zoom));
    }

    this.city.draw(ctx);
    this.ball.draw(ctx);
    for (const p of this.players) p.draw(ctx);
    this.explMgr.draw(ctx);
    for (const d of this.debris) d.draw(ctx);

    ctx.restore();

    // HUD always at 1:1 scale
    this._drawHUD(ctx);
  }

  _drawStars(ctx) {
    for (const s of this.stars) {
      const tw = 0.5 + 0.5 * Math.sin(this.starT * s.sp + s.tw);
      ctx.save();
      ctx.globalAlpha = s.a * tw;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawHUD(ctx) {
    this._drawWind(ctx);
    this._drawScores(ctx);
    this._drawActiveIndicator(ctx);
  }

  _drawWind(ctx) {
    const cx = CW / 2;
    const w = this.wind;
    const strong = w.speed > 10;
    const col = strong ? '#FF7070' : '#7DD3FC';

    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.beginPath();
    ctx.roundRect(cx - 90, 8, 180, 44, 8);
    ctx.fill();

    // Arrow row (y=26)
    const arrowY = 26;
    const maxLen = 80;
    const aLen = Math.max(6, (w.speed / 20) * maxLen);
    const tip = cx + (aLen / 2) * w.dir;
    const tail = cx - (aLen / 2) * w.dir;

    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(tail, arrowY);
    ctx.lineTo(tip, arrowY);
    ctx.moveTo(tip, arrowY);
    ctx.lineTo(tip - 8 * w.dir, arrowY - 5);
    ctx.moveTo(tip, arrowY);
    ctx.lineTo(tip - 8 * w.dir, arrowY + 5);
    ctx.stroke();

    // Label row (y=42)
    ctx.fillStyle = col;
    ctx.font = '11px "Courier New"';
    ctx.textAlign = 'center';
    ctx.fillText(`WIND  ${w.speed.toFixed(1)}`, cx, 42);
    ctx.textAlign = 'left';
  }

  _drawScores(ctx) {
    const pcols = ['#3B82F6', '#EF4444'];
    for (let i = 0; i < 2; i++) {
      const bx = i === 0 ? 10 : CW - 172;
      const bw = 162;

      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.beginPath();
      ctx.roundRect(bx, 10, bw, 70, 6);
      ctx.fill();

      // Player name
      ctx.fillStyle = pcols[i];
      ctx.font = 'bold 13px "Courier New"';
      ctx.textAlign = i === 0 ? 'left' : 'right';
      const nx = i === 0 ? bx + 10 : bx + bw - 10;
      ctx.fillText(this.names[i], nx, 30);

      // Shot count
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '11px "Courier New"';
      const shots = this.shotsFired[i];
      const shotTxt = `${shots} shot${shots === 1 ? '' : 's'}`;
      ctx.fillText(shotTxt, nx, 46);
      ctx.textAlign = 'left';

      // Score dots (centered)
      const dotGap = 15;
      const totalW = this.scoreLimit * dotGap - 4;
      const startDX = bx + (bw - totalW) / 2;
      for (let j = 0; j < this.scoreLimit; j++) {
        ctx.beginPath();
        ctx.arc(startDX + j * dotGap, 65, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = j < this.scores[i] ? pcols[i] : 'rgba(255,255,255,0.15)';
        ctx.fill();
      }
    }
  }

  _drawActiveIndicator(ctx) {
    if (this.state !== 'INPUT') return;
    const pcols = ['#3B82F6', '#EF4444'];
    const bx = this.activeP === 0 ? 10 : CW - 172;
    ctx.strokeStyle = pcols[this.activeP];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, 10, 162, 70, 6);
    ctx.stroke();
  }
}

// ─────────────────────────────────────────────
// Boot
// ─────────────────────────────────────────────
window.addEventListener('load', () => {
  new Game();
});
