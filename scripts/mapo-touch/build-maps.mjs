// public/mapo-tofu.webp から、触れる写真に使う「地図」を作る。
// 生成 AI は使わない。すべて元の写真の画素と、tofu.json の輪郭から計算する。
//   gloss.webp  … 光っている所の濃さ(0〜1)
//   base.webp   … 光を抜いた下地の色(低解像度)
//   relief.webp … 細かな凹凸
//   plate.webp  … 豆腐が揺れたときに背後からのぞく餡(縁の内側だけ)
//   matte.webp  … R=豆腐の範囲 G=背後の餡がある所 B=どの豆腐か(番号×8。0=なし、大きいほど手前)
//   form.webp   … R=豆腐からの距離 G=面の向き(0左前 .5上 1右前)
//   rise.webp   … 豆腐1個ずつの高さ(餡に接する所0→いちばん高い角1)。45×45 の網の目を縦に並べたもの
//   depth.webp  … 奥行き(明るいほど手前)
// 使い方: node scripts/mapo-touch/build-maps.mjs [--debug <dir>]
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.join(root, "public/mapo-touch");
const dbg = process.argv.includes("--debug") ? process.argv[process.argv.indexOf("--debug") + 1] : null;
await mkdir(out, { recursive: true });
const spec = JSON.parse(await readFile(path.join(import.meta.dirname, "tofu.json"), "utf8"));

const { data: px, info } = await sharp(path.join(root, "public/mapo-tofu.webp")).removeAlpha().raw()
  .toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, N = W * H;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lin = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2));
const toS = (v) => Math.pow(clamp(v), 1 / 2.2);
const ch = [0, 1, 2].map((c) => Float32Array.from({ length: N }, (_, i) => lin[px[i * 3 + c]]));

// ---- 道具 ----
function blur(src, sigma) { // 箱ぼかし3回 ≒ ガウス
  let a = src;
  const r = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma) / 3 + 1) / 2 - 0.5));
  for (let k = 0; k < 3; k++) a = boxV(boxH(a, r), r);
  return a;
}
function boxH(s, r) {
  const d = new Float32Array(N), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W; let t = 0;
    for (let x = -r; x <= r; x++) t += s[o + clamp(x, 0, W - 1)];
    for (let x = 0; x < W; x++) { d[o + x] = t / n; t += s[o + Math.min(W - 1, x + r + 1)] - s[o + Math.max(0, x - r)]; }
  }
  return d;
}
function boxV(s, r) {
  const d = new Float32Array(N), n = 2 * r + 1;
  for (let x = 0; x < W; x++) {
    let t = 0;
    for (let y = -r; y <= r; y++) t += s[clamp(y, 0, H - 1) * W + x];
    for (let y = 0; y < H; y++) { d[y * W + x] = t / n; t += s[Math.min(H - 1, y + r + 1) * W + x] - s[Math.max(0, y - r) * W + x]; }
  }
  return d;
}
function morph(s, r, pick) { // 円に近い窓の最小/最大。横の帯を先に求めてから縦に重ねる
  const spans = new Map(); // 帯の半分の幅 → その幅の横の最小/最大
  const row = (w) => {
    if (!spans.has(w)) {
      const h = new Float32Array(N);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const o = y * W, z = Math.min(W - 1, x + w);
        let v = s[o + x];
        for (let k = Math.max(0, x - w); k <= z; k++) v = pick(v, s[o + k]);
        h[o + x] = v;
      }
      spans.set(w, h);
    }
    return spans.get(w);
  };
  const d = Float32Array.from(s);
  for (let oy = -r; oy <= r; oy++) {
    const h = row(Math.min(r, Math.floor(Math.sqrt(r * r + 1 - oy * oy))));
    for (let y = 0; y < H; y++) for (let o = y * W, q = clamp(y + oy, 0, H - 1) * W, x = 0; x < W; x++) d[o + x] = pick(d[o + x], h[q + x]);
  }
  return d;
}
const flat = new WeakMap(); // 折れ線ごとの下ごしらえ: 始点・向き・中点・半分の長さ
const segDist = (x, y, pts, closed) => {
  let f = flat.get(pts);
  if (!f) {
    const n = pts.length - (closed ? 0 : 1), a = new Float64Array(n * 7);
    for (let i = 0; i < n; i++) {
      const [ax, ay] = pts[i], [cx, cy] = pts[(i + 1) % pts.length], vx = cx - ax, vy = cy - ay;
      a.set([ax, ay, vx, vy, (ax + cx) / 2, (ay + cy) / 2, Math.hypot(vx, vy) / 2], i * 7);
    }
    flat.set(pts, (f = { a, n, last: 0 }));
  }
  const { a, n } = f;
  let best = 1e18, reach = 1e9, bx = 0, by = 0, hit = 0;
  const test = (i) => {
    const o = i * 7, ax = a[o], ay = a[o + 1], vx = a[o + 2], vy = a[o + 3];
    const t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1));
    const qx = ax + vx * t, qy = ay + vy * t, d = (x - qx) ** 2 + (y - qy) ** 2;
    if (d < best) { best = d; reach = Math.sqrt(d); bx = qx; by = qy; hit = i; }
  };
  test(f.last); // となりの画素でいちばん近かった線から始め、明らかに遠い線は計算しない
  for (let i = 0; i < n; i++) {
    const o = i * 7, mx = x - a[o + 4], my = y - a[o + 5], far = reach + a[o + 6];
    if (mx * mx + my * my <= far * far) test(i);
  }
  f.last = hit;
  return [reach, bx, by];
};
const inside = (x, y, p) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};
// 点の並びを丸めて(Chaikin)、折れ線の角が動きに出ないようにする
const round = (pts, closed, n = 2) => {
  for (; n--;) {
    const o = closed ? [] : [pts[0]];
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) o.push(pts[pts.length - 1]);
    pts = o;
  }
  return pts;
};
const at = (c, x, y, from = ch) => { // 双一次補間
  x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001);
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0, a = from[c];
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy;
};

// ---- 餡の範囲とねぎ ----
const sauceHard = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sauceHard[y * W + x] = inside(x, y, spec.sauce) ? 1 : 0;
const sauce = blur(sauceHard, 7).map((v) => smooth(0.45, 0.95, v));
const green = new Float32Array(N);
for (let i = 0; i < N; i++) green[i] = ch[1][i] > ch[0][i] * 1.02 ? 1 : 0;
const greenSoft = blur(green, 2).map((v) => smooth(0.15, 0.6, v));

// ---- 豆腐: 範囲・番号・高さ・距離・背後 ----
const matte = new Float32Array(N), dist = new Float32Array(N).fill(1), rise = new Float32Array(N);
const label = new Uint8Array(N); // どの豆腐か(1〜)。0=豆腐の近くではない
const near = new Float32Array(N).fill(-1e9); // その番号の輪郭からの距離(内側が正)
const plate = [0, 1, 2].map(() => new Float32Array(N));
const plateFill = new Uint8Array(N); // 背後の画像に中身がある所(使う所より広い)
const body = new Float32Array(N); // 切り抜かない豆腐の範囲(奥行きの地図に使う)
const plateMask = new Float32Array(N), face = new Float32Array(N).fill(0.5);
const meta = [];
// 背後に使う絵からは小さな光の粒を抜く(縁に灰色の点となって残るため)
const dull = ch.map((c) => blur(morph(morph(c, 5, Math.min), 5, Math.max), 1));
const PAD = 40, CLEAN = 6.5, EDGE = 7.5, MESH = 45;
const patches = new Uint8Array(MESH * MESH * spec.tofu.length);

// 1周目: 形を調べる。奥の豆腐から順に置き、手前の豆腐が上書きする
const shapes = spec.tofu.map((t, order) => {
  const O = round(t.outline, true, t.soft ? 1 : 2), TE = round(t.topEdge, false), BA = round(t.base, false, t.soft ? 1 : 2);
  const xs = O.map((p) => p[0]), ys = O.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const topPoly = [...TE, ...(() => { // 上面 = 境目の線 + 奥側の輪郭
    const close = (q) => O.reduce((b, p, i) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; return d < b[0] ? [d, i] : b; }, [1e9, 0])[1];
    const a = close(TE[TE.length - 1]), b = close(TE[0]), r = [];
    for (let i = a; ; i = (i - 1 + O.length) % O.length) { r.push(O[i]); if (i === b) break; }
    return r;
  })()];
  // 上面の高さは角から補間する(写真の豆腐は片側が餡に沈んでいる)
  const topH = (x, y) => {
    let s = 0, w = 0;
    for (const [cx, cy, h] of t.corners) { const k = 1 / ((x - cx) ** 2 + (y - cy) ** 2 + 900); s += h * k; w += k; }
    return s / w;
  };
  const hAt = (x, y) => {
    const a = segDist(x, y, BA)[0];
    // 餡や手前の豆腐がかぶっている縁では、隠れた所が見えないように動きを消していく
    if (inside(x, y, topPoly)) return topH(x, y) * (t.soft ? smooth(0, 34, a) : 1);
    const [b, ex, ey] = segDist(x, y, TE);
    return (topH(ex, ey) * a) / (a + b || 1);
  };
  // 輪郭からの距離(内側が正)と高さ。写真の外まで含めた四角の中だけで計算する
  const wx = x0 - PAD, wy = y0 - PAD, ww = x1 + PAD - wx + 1, wh = y1 + PAD - wy + 1;
  const sd = new Float32Array(ww * wh), ex = new Float32Array(ww * wh), ey = new Float32Array(ww * wh), h = new Float32Array(ww * wh);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
    const i = y * ww + x, X = wx + x, Y = wy + y, isIn = inside(X, Y, O), [d, qx, qy] = segDist(X, Y, O, true);
    sd[i] = isIn ? d : -d; ex[i] = qx; ey[i] = qy;
    h[i] = isIn ? hAt(X, Y) : hAt(qx + (qx - X) * 0.02, qy + (qy - Y) * 0.02); // 外側は一番近い縁の値
    if (t.warp) h[i] *= smooth(-t.warp, 2, sd[i]); // まわりへ向けて、だんだん動かなくする
  }
  const soft = smoothWin(sd, ww, wh, 2.5), hs = smoothWin(h, ww, wh, t.warp ? 4 : 2.2);
  const box = [wx + 8, wy + 8, x1 + PAD - 8, y1 + PAD - 8];
  for (let r = 0; r < MESH; r++) for (let c = 0; c < MESH; c++) { // 網の目の高さ
    const x = Math.min(ww - 1.001, 8 + ((box[2] - box[0]) * c) / (MESH - 1)), y = Math.min(wh - 1.001, 8 + ((box[3] - box[1]) * r) / (MESH - 1));
    const i = (y | 0) * ww + (x | 0), fx = x % 1, fy = y % 1;
    patches[(order * MESH + r) * MESH + c] = Math.round(255 * clamp((hs[i] * (1 - fx) + hs[i + 1] * fx) * (1 - fy) + (hs[i + ww] * (1 - fx) + hs[i + ww + 1] * fx) * fy));
  }
  return { t, order, O, BA, topPoly, x0, x1, y0, y1, box, wx, wy, ww, wh, sd, ex, ey, soft, hs };
});
function smoothWin(s, w, h, sigma) {
  const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0), t = new Float32Array(s.length), o = new Float32Array(s.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += s[y * w + clamp(x + i, 0, w - 1)] * k[i + r]; t[y * w + x] = v / sum; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += t[clamp(y + i, 0, h - 1) * w + x] * k[i + r]; o[y * w + x] = v / sum; }
  return o;
}
/** 四角の中の画素を順に回す。端の 4px は勾配を取るために空ける */
const each = (s, f) => {
  for (let y = Math.max(4, s.wy + 4); y < Math.min(H - 1, s.wy + s.wh - 4); y++) for (let x = Math.max(1, s.wx + 4); x < Math.min(W - 1, s.wx + s.ww - 4); x++)
    f(y * W + x, (y - s.wy) * s.ww + (x - s.wx), x, y);
};
for (const s of shapes) each(s, (i, j) => {
  const d = s.sd[j];
  if (d >= 0) dist[i] = 0;
  if (d < -EDGE - 4 - (s.t.blur ?? 0) * 1.3) return;
  // 切り抜く豆腐のふちのにじみは、奥のぼけた豆腐の上でもその豆腐のものにする(残すと細い線になる)
  const over = !s.t.warp && d > -EDGE && label[i] && shapes[label[i] - 1].t.warp;
  if (d > -1.6 || over || !label[i] || (near[i] < 0 && d > near[i])) { label[i] = s.order + 1; near[i] = d; }
});
{ // 豆腐からの距離(餡の動きに使う)
  const seeds = Float32Array.from({ length: N }, (_, i) => (dist[i] === 0 ? 0 : 1e6));
  const pass = (a, b, w) => { if (seeds[b] + w < seeds[a]) seeds[a] = seeds[b] + w; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; pass(i, i - 1, 1); pass(i, i - W, 1); pass(i, i - W - 1, 1.414); pass(i, i - W + 1, 1.414); }
  for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; pass(i, i + 1, 1); pass(i, i + W, 1); pass(i, i + W + 1, 1.414); pass(i, i + W - 1, 1.414); }
  for (let i = 0; i < N; i++) dist[i] = Math.min(1, seeds[i] / 90);
}
// 餡だけをぼかしたもの。背後に使える画素がない所(器のふち・手前の豆腐)は、この色で埋める
const wet = new Float32Array(N), pool = ch.map(() => new Float32Array(N));
{
  const brim = round(spec.sauce, true);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (dist[i] > 0.05 && inside(x, y, brim)) wet[i] = smooth(4, 16, segDist(x, y, brim, true)[0]) * (1 - 0.9 * smooth(0.12, 0.4, dull[1][i])); // 白く光る所は混ぜない
  }
  const w = blur(blur(wet, 14), 14);
  for (let c = 0; c < 3; c++) { const v = blur(blur(dull[c].map((q, i) => q * wet[i]), 14), 14); for (let i = 0; i < N; i++) pool[c][i] = v[i] / (w[i] || 1e-6); }
}
// stain を付けた豆腐の背後に使う。すぐ奥が真っ白な所を、餡に染まった影の色にする(白いままだと浮いて見える)
const STAIN = [0.6, 0.24, 0.08];
const sauceLine = round(spec.sauce, true);
const rimFree = (x, y) => (inside(x, y, sauceLine) ? smooth(4, 16, segDist(x, y, sauceLine, true)[0]) : 0);
// 2周目: 縁の濃さと、背後の絵
for (const s of shapes) {
  const { t, order, soft, sd: SD, ww } = s, haze = t.blur ?? 0, band = 5 + haze * 1.4;
  const edge = EDGE + haze * 1.3, clean = CLEAN + haze * 1.5; // ぼけた豆腐ほど、縁の外まで豆腐の色がにじんでいる
  // 背後の絵に使える度合い。手前にある別の豆腐と、器のふちは使わない
  const free = (x, y) => {
    const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1), l = label[i];
    if (l > order + 1 && near[i] >= -2) return 0;
    if (l && near[i] > 0) return 1;
    return smooth(0, 0.5, Math.max(wet[i], dist[i] <= 0.05 ? rimFree(x, y) : 0));
  };
  each(s, (i, j, x, y) => {
    const sd = SD[j], own = label[i] === order + 1;
    if (own) { rise[i] = s.hs[j]; if (t.warp) body[i] = smooth(-6, 6, sd); }
    if (t.warp) return; // 切り抜かない豆腐
    if (own && sd >= 0 && !inside(x, y, s.topPoly)) face[i] = x < t.front ? 0 : 1;
    // 縁の外側は元の写真のまま広めに入れておく(圧縮で縁に線が出ないように)
    if (sd < 0 && sd > -22 && !plateMask[i] && !plateFill[i]) for (let c = 0; c < 3; c++) { plate[c][i] = ch[c][i]; if (c === 2) plateFill[i] = 1; }
    if (sd < -edge || !own) return;
    let nx = soft[j - 2] - soft[j + 2], ny = soft[j - 2 * ww] - soft[j + 2 * ww]; // 外向き
    { const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; }
    const qx = x + nx * sd, qy = y + ny * sd; // いちばん近い輪郭上の点
    const geo = smooth(-1.6 - haze, 1.6 + haze, sd);
    let a = geo;
    if (Math.abs(sd) < band) {
      // 縁の近くだけ、内側と外側の色から「どれだけ豆腐か」を見積もる
      const F = [0, 0, 0], B = [0, 0, 0]; let n = 0;
      for (let u = -3; u <= 3; u++) for (let k = 4; k <= 9; k++) {
        const bx = qx - ny * u * 1.5, by = qy + nx * u * 1.5, kk = k + haze * 1.2; n++;
        for (let c = 0; c < 3; c++) { F[c] += toS(at(c, bx - nx * kk, by - ny * kk)); B[c] += toS(at(c, bx + nx * (kk - 0.5), by + ny * (kk - 0.5))); }
      }
      let num = 0, den = 0;
      for (let c = 0; c < 3; c++) { const f = F[c] / n, b = B[c] / n; num += (toS(ch[c][i]) - b) * (f - b); den += (f - b) ** 2; }
      const est = clamp(num / (den || 1)), conf = smooth(0.02, 0.12, den);
      const wide = smooth(-2.6 - haze, 2.6 + haze, sd); // 幅を広めに許しつつ、線から離れすぎた誤りは切る
      a = geo * (1 - conf * 0.7) + clamp(est, wide - 0.3, wide + 0.3) * conf * 0.7;
      a *= smooth(-3.2 - haze * 1.2, -1.2 - haze * 0.6, sd);
      a = 1 - (1 - a) * (1 - smooth(1.2 + haze * 0.6, 3.2 + haze * 1.2, sd));
    }
    matte[i] = clamp(a);
    // 背後: 縁の外側の画素を鏡のように内側へ折り返す
    if (sd >= 34) return;
    // 輪郭のすぐ外は豆腐の照り返しで明るい。そこを軸に折り返すと細い光の線になるので、
    // 少し離れた線を鏡の軸にして、切り替えも幅を持たせる
    const e = Math.max(clean, sd + 2 * clean);
    // 動かない線のそばでは背後は見えない。写真のままにして、縁に線が出ないようにする
    plateMask[i] = smooth(-edge, -edge + 4 + haze * 0.5, sd) * smooth(3, 13, segDist(x, y, s.BA)[0]);
    plateFill[i] = 1;
    // 奥へ行くほど、鏡の像をぼかして影を足す(形をくり返して見せない)
    const deep = Math.max(0, sd), spread = 0.8 + deep * 0.22, shade = 1 - 0.30 * smooth(-2, 12, sd);
    const v = [0, 0, 0]; let w = 0;
    for (let u = -3; u <= 3; u++) for (let k = -1; k <= 1; k++) {
      const r = Math.max(clean, e + k * spread * 0.7), X = qx + nx * r - ny * u * spread, Y = qy + ny * r + nx * u * spread;
      const g = Math.exp(-(u * u) / 4 - (k * k) / 1.5), f = free(X, Y);
      const o = clamp(Math.round(Y), 0, H - 1) * W + clamp(Math.round(X), 0, W - 1);
      const back = t.stain ? smooth(0.16, 0.4, dull[1][o]) * smooth(-8, 1, sd) : 0; // 白い所ほど強く染める
      for (let c = 0; c < 3; c++) v[c] += (f ? at(c, X, Y, dull) * f * (1 - back * (1 - STAIN[c])) : 0) * g + (1 - f) * pool[c][i] * g;
      w += g;
    }
    for (let c = 0; c < 3; c++) plate[c][i] = (v[c] / w) * shade;
  });
  const mean = (p, k) => Math.round(p.reduce((a, q) => a + q[k], 0) / p.length);
  // となりへの伝わり方: 輪郭どうしが近いほど強い
  const next = shapes.filter((o) => o !== s).map((o) => {
    let d = 1e9;
    for (const p of s.O) for (const q of o.O) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
    return [o.order, Math.round(Math.sqrt(d))];
  }).filter(([, d]) => d < 80);
  const thin = (p) => p.filter((_, i) => i % (t.soft ? 2 : 1) === 0);
  meta.push({ id: t.id, outline: thin(t.outline), box: s.box, top: [mean(s.topPoly, 0), mean(s.topPoly, 1)], pivot: [mean(s.BA, 0), mean(s.BA, 1)], size: [s.x1 - s.x0, s.y1 - s.y0], warp: !!t.warp, next });
}
// 写真の端で切れている豆腐は、端の画素をそのまま外へ続ける(揺れても端にすき間が出ないように)
for (const m of [matte, label, plateMask, plateFill, rise, face, ...plate]) {
  for (let y = 0; y < H; y++) { m[y * W + W - 1] = m[y * W + W - 2]; m[y * W] = m[y * W + 1]; }
  for (let x = 0; x < W; x++) m[(H - 1) * W + x] = m[(H - 2) * W + x];
}
const matteS = blur(matte, 0.5).map((v, i) => (v + matte[i]) / 2);
for (let c = 0; c < 3; c++) for (let i = 0; i < N; i++) plate[c][i] = toS(plate[c][i]);

// ---- 奥行きの地図 ----
// 卓上の平らな面は、写真の中で「近さ」が縦の位置に比例する。そこへ豆腐と器の高さを足す
const rimHard = new Float32Array(N), depth = new Float32Array(N);
const rim = round(spec.rim, true), brim = round(spec.sauce, true);
for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) {
  const inBowl = inside(x, y, rim), inSauce = inside(x, y, brim);
  let v = 0;
  if (!inBowl) v = -0.09;
  else if (!inSauce) { const a = segDist(x, y, brim, true)[0], b = segDist(x, y, rim, true)[0]; v = 0.055 * (a / (a + b || 1)); }
  for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) if (y + j < H && x + k < W) rimHard[(y + j) * W + x + k] = v;
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  depth[i] = 0.66 + 0.4 * (y / H) + rimHard[i] + 0.085 * rise[i] * Math.max(matteS[i], body[i]);
}
const depthS = blur(depth, 9), DEPTH = [0.5, 1.2]; // 書き出すときの下限と上限

// ---- 光(gloss)と下地(base) ----
// 赤い油やひき肉は青が弱く、白い反射は青を持ち上げる。青の「小さく明るい所」= 反射。
const blue = blur(ch[2], 0.6);
const open = (r) => morph(morph(blue, r, Math.min), r, Math.max);
const baseSauce = blur(open(8), 3);
const gloss = new Float32Array(N);
const pale = blur(blue, 16); // 広く白っぽい所(まだ輪郭を取っていない豆腐)は、豆腐と同じ扱いにする
for (let i = 0; i < N; i++) {
  const s = Math.max(0, blue[i] - baseSauce[i]);
  const g1 = smooth(0.018, 0.16, s);                         // 餡・肉
  const mn = Math.min(ch[0][i], ch[1][i], ch[2][i]);
  const g2 = smooth(0.42, 0.8, mn);                          // 豆腐の白い照り
  const m = Math.max(matteS[i], smooth(0.16, 0.34, pale[i]));
  gloss[i] = (g1 * (1 - m) + Math.max(g2, g1 * 0.6) * m) * sauce[i] * (1 - greenSoft[i] * 0.85);
}
const wide = blur(morph(gloss, 1, Math.max), 0.8);      // ふちの薄い輪が残らないよう、わずかに太らせる
const glossS = Float32Array.from(wide, (v, i) => clamp(Math.max(v, gloss[i])));
// 反射を抜いた下地: 反射でない画素だけで重み付きぼかし(近い所ほど優先)
const wgt = Float32Array.from(glossS, (g) => Math.pow(1 - g, 6) + 1e-5);
const base = [0, 1, 2].map(() => new Float32Array(N));
{
  const levels = [3, 6, 14];
  const ws = levels.map((s) => blur(wgt, s));
  for (let c = 0; c < 3; c++) {
    const cs = levels.map((s) => blur(ch[c].map((v, i) => v * wgt[i]), s));
    for (let i = 0; i < N; i++) {
      let v = cs[2][i] / ws[2][i];
      for (const k of [1, 0]) { const w = smooth(0.05, 0.35, ws[k][i]); v = v * (1 - w) + (cs[k][i] / ws[k][i]) * w; }
      base[c][i] = v;
    }
  }
}
// ---- 凹凸 ----
const lum = Float32Array.from({ length: N }, (_, i) => toS(0.5 * base[0][i] + 0.4 * base[1][i] + 0.1 * base[2][i]));
const raw = Float32Array.from({ length: N }, (_, i) => toS(0.4 * ch[0][i] + 0.4 * ch[1][i] + 0.2 * ch[2][i]));
const fine = blur(raw, 1.6), mid = blur(raw, 5), low = blur(lum, 16);
const relief = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const v = (fine[i] - mid[i]) * 1.1 + (mid[i] - low[i]) * 1.5;
  relief[i] = clamp(0.5 + v * 0.9 * sauce[i] * (1 - 0.65 * matteS[i]) * (1 - 0.6 * greenSoft[i]));
}

// ---- 書き出し ----
const gray = (a, f = (v) => v) => Buffer.from(Uint8Array.from(a, (v) => Math.round(clamp(f(v)) * 255)));
const rgb = (a, b, c) => { const o = Buffer.alloc(N * 3); for (let i = 0; i < N; i++) { o[i * 3] = Math.round(clamp(a[i]) * 255); o[i * 3 + 1] = Math.round(clamp(b[i]) * 255); o[i * 3 + 2] = Math.round(clamp(c[i]) * 255); } return o; };
const img = (b, n) => sharp(b, { raw: { width: W, height: H, channels: n } });
const save = async (name, s) => { const f = path.join(out, name); await s.toFile(f); console.log(name.padEnd(14), ((await stat(f)).size / 1024).toFixed(1) + "KB"); };
await save("gloss.webp", img(gray(glossS), 1).webp({ quality: 62, effort: 6 }));
await save("relief.webp", img(gray(relief), 1).resize(1024).webp({ quality: 60, effort: 6 }));
await save("base.webp", img(rgb(...base.map((c) => c.map(toS))), 3).resize(512).webp({ quality: 78, effort: 6 }));
await save("plate.webp", img(rgb(...plate.map((c) => c.map((v, i) => (plateFill[i] ? v : 0)))), 3).webp({ quality: 90, effort: 6, smartSubsample: true }));
await save("matte.webp", img(rgb(matteS, plateMask, Float32Array.from(label, (l) => (l * 8) / 255)), 3).webp({ lossless: true, effort: 6 }));
await save("form.webp", img(rgb(dist, blur(face, 2), dist), 3).resize(768, 512, { kernel: "cubic" }).webp({ lossless: true, effort: 6 }));
await save("rise.webp", sharp(Buffer.from(patches), { raw: { width: MESH, height: MESH * shapes.length, channels: 1 } }).webp({ lossless: true, effort: 6 }));
await save("depth.webp", img(gray(depthS, (v) => (v - DEPTH[0]) / (DEPTH[1] - DEPTH[0])), 1).resize(192, 128, { kernel: "cubic" }).webp({ lossless: true, effort: 6 }));
await writeFile(path.join(root, "src/components/mapo-touch/tofu.data.json"), JSON.stringify({ width: W, height: H, mesh: MESH, depth: DEPTH, tofu: meta }));
if (dbg) {
  await img(gray(matteS), 1).png().toFile(path.join(dbg, "d_matte.png"));
  await img(gray(rise), 1).png().toFile(path.join(dbg, "d_height.png"));
  await img(gray(depthS, (v) => (v - DEPTH[0]) / (DEPTH[1] - DEPTH[0])), 1).png().toFile(path.join(dbg, "d_depth.png"));
  await img(gray(plateMask), 1).png().toFile(path.join(dbg, "d_plate.png"));
  await img(gray(glossS), 1).png().toFile(path.join(dbg, "d_gloss.png"));
  await img(gray(relief), 1).png().toFile(path.join(dbg, "d_relief.png"));
  await img(rgb(...base.map((c) => c.map(toS))), 3).png().toFile(path.join(dbg, "d_base.png"));
  // 反射を消した写真 / 豆腐を抜いた写真(品質の目視用)
  await img(rgb(...ch.map((c, k) => c.map((v, i) => { const p = toS(v); return p - glossS[i] * (p - toS(base[k][i])); }))), 3).png().toFile(path.join(dbg, "d_matfree.png"));
  await img(rgb(...ch.map((c, k) => c.map((v, i) => (plateMask[i] ? plate[k][i] : toS(v) * (1 - matteS[i]))))), 3).png().toFile(path.join(dbg, "d_hole.png"));
}
