// 豆腐1個の揺れ。
// 底は餡に接して動かず、中ほど(m)と上面(t)の2つの重りがばねでつながる。
// 上が下に遅れてついてくるので、板を傾けたような動きではなく、絹豆腐の「ぷるん」になる。
// 単位: 写真の画素(1536×1024)と秒。

const STEP = 1 / 240;
/** 触れた所から遠い側へ揺れが伝わる遅れを作るための記録(1/120秒ごと) */
export const HISTORY = 10;

export const FEEL = {
  /** ゆっくりした揺れの速さ(Hz) */
  sway: 3.1,
  /** 全体が止まっていく速さ(大きいほど早く止まる) */
  calm: 5,
  /** 中と上のずれが消える速さ */
  inner: 5.5,
  /** 押しつぶれの速さ(Hz)と止まる速さ */
  squash: 4.3,
  squashCalm: 6.4,
  /** 触れた所のくぼみ */
  dent: 5.2,
  dentCalm: 13,
  /** 押す力がかかる時間(秒)。一瞬で弾かず、指が沈む間を作る */
  push: 0.066,
  /** 最後は静かに止まるよう、この時間(秒)から止める力を増やす */
  hush: 0.75,
} as const;

type Push = { t: number; x: number; y: number; s: number; w: number; d: number };

export class Jelly {
  // 位置: mx,my, tx,ty, s(つぶれ), w(ねじれ), d(くぼみ) / 速度は後半
  private q = new Float64Array(14);
  private pushes: Push[] = [];
  private rest = 0;
  private odd = false;
  private age = 0;
  /** 触れた位置(写真の画素) */
  touch: [number, number] = [0, 0];
  /** [mx,my,tx,ty] と [s,w,d,0] を新しい順に並べたもの */
  readonly sway = new Float32Array(HISTORY * 4);
  readonly body = new Float32Array(HISTORY * 4);
  active = false;

  /** pace=揺れの速さの個体差(1 が基準)。全部が同じ拍子で揺れないようにする */
  constructor(private pace = 1) {}

  /** x,y=押す向きと強さ(画素) / s=つぶす強さ / w=ねじり / d=くぼみ / wait=伝わるまでの遅れ(秒) */
  push(x: number, y: number, s: number, w: number, d: number, wait = 0) {
    this.pushes.push({ t: -wait, x, y, s, w, d });
    this.active = true;
    this.age = -wait;
  }

  step(dt: number) {
    if (!this.active) return;
    this.rest += dt;
    while (this.rest >= STEP) {
      this.rest -= STEP;
      this.tick();
    }
    const q = this.q;
    let size = 0;
    for (let i = 0; i < 7; i++) size = Math.max(size, Math.abs(q[i]) * (i === 5 ? 120 : 1), Math.abs(q[i + 7]) * (i === 5 ? 4 : 0.035));
    if (!this.pushes.length && size < 0.03) {
      q.fill(0);
      this.sway.fill(0);
      this.body.fill(0);
      this.active = false;
    }
  }

  private tick() {
    const q = this.q, f = FEEL;
    let fx = 0, fy = 0, fs = 0, fw = 0, fd = 0;
    for (const p of this.pushes) {
      p.t += STEP;
      // 山なりの力。合計が 1 になる
      const k = p.t > 0 && p.t < f.push ? ((Math.PI / 2) * Math.sin((Math.PI * p.t) / f.push)) / f.push : 0;
      fx += p.x * k; fy += p.y * k; fs += p.s * k; fw += p.w * k; fd += p.d * k;
    }
    this.pushes = this.pushes.filter((p) => p.t < f.push);
    this.age += STEP;
    const hush = 1 + 2.2 * Math.min(Math.max((this.age - f.hush) / 0.5, 0), 1);
    const w1 = 2 * Math.PI * f.sway * this.pace,
      // 続けて触れても大きく崩れないよう、伸びるほど硬くなる
      k = (w1 / 0.618) ** 2 * (1 + (q[2] * q[2] + q[3] * q[3]) / 700);
    for (let a = 0; a < 2; a++) {
      const m = q[a], t = q[a + 2], vm = q[a + 7], vt = q[a + 9], F = a ? fy : fx;
      // 力は「1 の強さで約 1 画素動く」ように w1 で揃える
      q[a + 7] += STEP * (-k * m + k * (t - m) - f.calm * hush * vm + f.inner * (vt - vm) + F * w1 * 0.55);
      q[a + 9] += STEP * (-k * (t - m) - f.calm * hush * vt + f.inner * (vm - vt) + F * w1 * 1.35);
    }
    const osc = (i: number, hz: number, c: number, F: number) => {
      const w = 2 * Math.PI * hz * this.pace;
      q[i + 7] += STEP * (-w * w * q[i] - c * hush * q[i + 7] + F * w * 1.5);
    };
    osc(4, f.squash, f.squashCalm, fs);
    osc(5, f.sway * 1.25, f.calm * 1.15, fw);
    osc(6, f.dent, f.dentCalm, fd);
    for (let i = 0; i < 7; i++) q[i] += STEP * q[i + 7];
    this.odd = !this.odd;
    if (this.odd) return;
    this.sway.copyWithin(4, 0, (HISTORY - 1) * 4);
    this.body.copyWithin(4, 0, (HISTORY - 1) * 4);
    for (let i = 0; i < 4; i++) this.sway[i] = q[i];
    for (let i = 0; i < 3; i++) this.body[i] = q[i + 4];
  }
}
