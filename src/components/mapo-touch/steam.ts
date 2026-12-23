// 湯気の流れ。粗い網の目で空気の動きを計算し、「湯気がどれだけ流されたか」を描画へ渡す。
// 単位: 写真の画素(1536×1024)と秒。

const CELL = 32;
export const FLOW_W = 48;
export const FLOW_H = 32;
const N = FLOW_W * FLOW_H;
const at = (x: number, y: number) => y * FLOW_W + x;

export class Flow {
  private u = new Float32Array(N);
  private v = new Float32Array(N);
  private dx = new Float32Array(N);
  private dy = new Float32Array(N);
  private stirred = new Float32Array(N);
  private p = new Float32Array(N);
  private div = new Float32Array(N);
  private spare = [0, 1, 2, 3, 4].map(() => new Float32Array(N));
  /** [流された量x, y, かき混ぜ具合, 0] */
  readonly out = new Float32Array(N * 4);
  active = false;

  /** 手やマウスが通る。vx,vy は速さ(画素/秒) */
  stir(x: number, y: number, vx: number, vy: number, dt: number) {
    const speed = Math.hypot(vx, vy);
    if (speed < 20) return;
    const cap = Math.min(speed, 1100) / speed, k = 1 - Math.exp(-dt / 0.05);
    this.splat(x, y, 92, (i, w) => {
      this.u[i] += (vx * cap * 0.42 - this.u[i]) * w * k;
      this.v[i] += (vy * cap * 0.42 - this.v[i]) * w * k;
      this.stirred[i] = Math.min(1, this.stirred[i] + w * k * Math.min(speed / 900, 1) * 0.7);
    });
  }

  /** 触れた所から、ふわっと押し上げる */
  puff(x: number, y: number, power: number) {
    this.splat(x, y - 20, 80, (i, w, ox, oy) => {
      this.u[i] += ox * 1.1 * w * power;
      this.v[i] += (oy * 0.8 - 90) * w * power;
    });
  }

  private splat(x: number, y: number, r: number, f: (i: number, w: number, ox: number, oy: number) => void) {
    const reach = r * 2.2;
    for (let gy = Math.max(1, Math.floor((y - reach) / CELL)); gy < FLOW_H - 1 && gy * CELL < y + reach; gy++)
      for (let gx = Math.max(1, Math.floor((x - reach) / CELL)); gx < FLOW_W - 1 && gx * CELL < x + reach; gx++) {
        const ox = (gx + 0.5) * CELL - x, oy = (gy + 0.5) * CELL - y;
        f(at(gx, gy), Math.exp(-(ox * ox + oy * oy) / (2 * r * r)), ox, oy);
      }
    this.active = true;
  }

  private read(f: Float32Array, x: number, y: number) {
    x = Math.min(Math.max(x, 0), FLOW_W - 1.001);
    y = Math.min(Math.max(y, 0), FLOW_H - 1.001);
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = at(x0, y0);
    return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + FLOW_W] * (1 - fx) + f[i + FLOW_W + 1] * fx) * fy;
  }

  step(dt: number) {
    if (!this.active) return;
    const { u, v, p, div, spare } = this, h = dt / CELL;
    // 空気の流れに乗って運ばれる(湯気なので、全体がゆっくり上へ)
    const fields = [this.u, this.v, this.dx, this.dy, this.stirred];
    for (let y = 0; y < FLOW_H; y++) for (let x = 0; x < FLOW_W; x++) {
      const i = at(x, y), bx = x - u[i] * h, by = y - (v[i] - 34) * h;
      for (let k = 0; k < 5; k++) spare[k][i] = this.read(fields[k], bx, by);
    }
    fields.forEach((f, k) => f.set(spare[k]));
    // うずを少し強めて、煙らしい巻き込みを残す
    const curl = spare[0];
    for (let y = 1; y < FLOW_H - 1; y++) for (let x = 1; x < FLOW_W - 1; x++) {
      const i = at(x, y);
      curl[i] = (v[i + 1] - v[i - 1] - u[i + FLOW_W] + u[i - FLOW_W]) * 0.5;
    }
    for (let y = 2; y < FLOW_H - 2; y++) for (let x = 2; x < FLOW_W - 2; x++) {
      const i = at(x, y);
      const gx = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1]), gy = Math.abs(curl[i + FLOW_W]) - Math.abs(curl[i - FLOW_W]);
      const l = Math.hypot(gx, gy) + 4, s = curl[i] * dt * 3.2;
      u[i] += (gy / l) * s;
      v[i] -= (gx / l) * s;
    }
    // 空気は縮まない: 集まりすぎた分を逃がす(ここで左右に巻く流れが生まれる)
    for (let y = 1; y < FLOW_H - 1; y++) for (let x = 1; x < FLOW_W - 1; x++) {
      const i = at(x, y);
      div[i] = (u[i + 1] - u[i - 1] + v[i + FLOW_W] - v[i - FLOW_W]) * 0.5;
    }
    for (let n = 0; n < 14; n++) for (let y = 1; y < FLOW_H - 1; y++) for (let x = 1; x < FLOW_W - 1; x++) {
      const i = at(x, y);
      p[i] = (p[i - 1] + p[i + 1] + p[i - FLOW_W] + p[i + FLOW_W] - div[i]) * 0.25;
    }
    const slow = Math.exp(-dt / 1.0), back = Math.exp(-dt / 1.9), clear = Math.exp(-dt / 1.3);
    let most = 0;
    for (let y = 1; y < FLOW_H - 1; y++) for (let x = 1; x < FLOW_W - 1; x++) {
      const i = at(x, y);
      u[i] = (u[i] - (p[i + 1] - p[i - 1]) * 0.5) * slow;
      v[i] = (v[i] - (p[i + FLOW_W] - p[i - FLOW_W]) * 0.5) * slow;
      this.dx[i] = (this.dx[i] + u[i] * dt) * back;
      this.dy[i] = (this.dy[i] + v[i] * dt) * back;
      this.stirred[i] *= clear;
      most = Math.max(most, Math.abs(this.dx[i]), Math.abs(this.dy[i]), Math.abs(u[i]) * 0.2, Math.abs(v[i]) * 0.2, this.stirred[i] * 40);
    }
    if (most < 0.4) {
      for (const f of [...fields, p]) f.fill(0);
      this.active = false;
    }
    for (let i = 0; i < N; i++) {
      this.out[i * 4] = this.dx[i];
      this.out[i * 4 + 1] = this.dy[i];
      this.out[i * 4 + 2] = this.stirred[i];
    }
  }
}

/** くり返しても継ぎ目の出ない、なめらかなむら(4枚分)。湯気の形の元になる */
export function cloudTile(size: number) {
  let seed = 20240517;
  const rand = () => { // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const px = new Uint8Array(size * size * 4), sum = new Float32Array(size * size);
  const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
  for (let c = 0; c < 4; c++) {
    sum.fill(0);
    for (const [cells, gain] of [[8, 1], [16, 0.42], [32, 0.16]]) {
      const turn = Float32Array.from({ length: cells * cells }, () => rand() * Math.PI * 2);
      const step = cells / size;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const X = x * step, Y = y * step, x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0;
        const g = (ix: number, iy: number, ox: number, oy: number) => {
          const a = turn[(iy % cells) * cells + (ix % cells)];
          return Math.cos(a) * ox + Math.sin(a) * oy;
        };
        const u = ease(fx), v = ease(fy);
        const top = g(x0, y0, fx, fy) * (1 - u) + g(x0 + 1, y0, fx - 1, fy) * u;
        const low = g(x0, y0 + 1, fx, fy - 1) * (1 - u) + g(x0 + 1, y0 + 1, fx - 1, fy - 1) * u;
        sum[y * size + x] += (top * (1 - v) + low * v) * gain;
      }
    }
    for (let i = 0; i < sum.length; i++) px[i * 4 + c] = Math.min(255, Math.max(0, Math.round((0.5 + sum[i] * 0.72) * 255)));
  }
  return px;
}
