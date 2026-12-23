import data from "./tofu.data.json";
import { HISTORY, Jelly } from "./jelly";
import { AIR_FS, SCENE_FS, SCENE_VS, STEAM_FS, STEAM_VS, TOFU_FS, TOFU_VS } from "./shaders";
import { cloudTile, Flow, FLOW_H, FLOW_W } from "./steam";

const DIR = "/mapo-touch/";
const MAPS = ["gloss", "base", "relief", "plate", "matte", "form", "rise", "depth"] as const;
/** シェーダーでの名前。並びがテクスチャの番号になる */
const UNITS = ["Photo", "Gloss", "Base", "Relief", "Plate", "Matte", "Form", "Rise", "Depth", "Noise", "Flow", "Steam"];
const NOISE = 9, FLOW = 10, STEAM = 11;
const { width: W, height: H, mesh: MESH, depth: DEPTH } = data;
const TOFU = data.tofu;
/** 奥のぼけた豆腐(まわりごと揺らす)と、それ以外(切り抜いて動かす)の数 */
const FAR_COUNT = TOFU.filter((t) => t.warp).length, NEAR_COUNT = TOFU.length - FAR_COUNT;
/** 照りが光の位置に追いつく速さ(秒) */
const FOLLOW = 0.22;
/** 視点が追いつく速さ(秒)と、最大の動き。FOCUS の奥行きは動かず、手前と奥が逆へずれる */
const LOOK = 0.5, LOOK_X = 36, LOOK_Y = 15, FOCUS = 0.87;
/** 湯気の濃さ */
const AIR = 0.5;

type Program = { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type Grid = { vao: WebGLVertexArrayObject; count: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const bitmap = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
};

const inside = (x: number, y: number, p: number[][]) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};

/** 豆腐1個ずつの状態。大きさに合わせて、揺れの幅と速さを少し変える */
const pieces = () => TOFU.map((t, i) => {
  const gain = clamp(Math.sqrt((t.size[0] * t.size[1]) / (278 * 208)), 0.42, 1.1);
  const pace = t.id === "a" ? 1 : clamp(gain ** -0.3, 0.97, 1.2) * (1 + (((i * 7) % 5) - 2) * 0.012);
  return { ...t, id: i + 1, gain, jelly: new Jelly(pace), aim: [0, 0], /** 0=写真そのまま 1=豆腐と背後を分けて描く */ split: 0 };
});

/** 行き過ぎずに追いつく動き(臨界減衰)。[位置, 速さ] を返す */
const chase = (p: number, v: number, to: number, w: number, dt: number): [number, number] => {
  const d = p - to, j = (v + w * d) * dt, k = Math.exp(-w * dt);
  return [to + (d + j) * k, (v - w * j) * k];
};

/** 触れる麻婆豆腐の描画。WebGL2 が使えないときは create が null を返す */
export class MapoScene {
  static async create(canvas: HTMLCanvasElement, img: HTMLImageElement): Promise<MapoScene | null> {
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: "low-power", failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    const maps = await Promise.all(MAPS.map((n) => bitmap(`${DIR}${n}.webp`)));
    if (gl.isContextLost()) return null;
    // 土台は画面に出ている写真そのもの。同じ URL をもう一度取りにいくと、ブラウザの保存領域の
    // 順番待ちで止まることがあるため、表示中の img から直接写し取る
    const photo = document.createElement("canvas");
    photo.width = W;
    photo.height = H;
    const pen = photo.getContext("2d", { alpha: false });
    if (!pen) return null;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(img, 0, 0, W, H);
    return new MapoScene(canvas, gl, photo, maps);
  }

  private scene: Program;
  private tofu: Program;
  private mist: Program;
  private air: Program;
  private field: Grid;
  private patch: Grid;
  private empty: WebGLVertexArrayObject;
  private frameBuffer: WebGLFramebuffer;
  private mistSize = [1, 1];
  private items = pieces();
  private flow = new Flow();
  private view = [1, 1, 0, 0];
  private crisp = 0;
  // 光: いまの位置と、向かう位置
  private light = { x: W / 2, y: H * 0.42, on: 0, vx: 0, vy: 0 };
  private aim = { x: W / 2, y: H * 0.42, on: 0 };
  // 視点の動き
  private gaze = { x: 0, y: 0, vx: 0, vy: 0 };
  // 手の動き(湯気を流すため)
  private hand = { x: 0, y: 0, vx: 0, vy: 0, on: false };
  private clock = 0;
  // まとめて渡す値の置き場(毎フレーム作り直さない)
  private who = new Float32Array(NEAR_COUNT * 4);
  private close = new Float32Array(NEAR_COUNT * 4);
  private away = new Float32Array(NEAR_COUNT * 4);
  private press = new Float32Array(NEAR_COUNT * 2);
  private far = {
    box: new Float32Array(FAR_COUNT * 4), top: new Float32Array(FAR_COUNT * 4), base: new Float32Array(FAR_COUNT * 4),
    id: new Float32Array(FAR_COUNT * 2), sway: new Float32Array(FAR_COUNT * 8), body: new Float32Array(FAR_COUNT * 8),
  };
  private act = new Float32Array(TOFU.length + 1);

  private constructor(private canvas: HTMLCanvasElement, private gl: WebGL2RenderingContext, photo: HTMLCanvasElement, maps: ImageBitmap[]) {
    this.scene = this.program(SCENE_VS(NEAR_COUNT, FAR_COUNT, MESH), SCENE_FS(TOFU.length));
    this.tofu = this.program(TOFU_VS(HISTORY, MESH), TOFU_FS);
    this.mist = this.program(STEAM_VS, STEAM_FS);
    this.air = this.program(STEAM_VS, AIR_FS);
    [photo, ...maps].forEach((b, i) => this.texture(i, b, i === 0));
    for (const p of [this.scene, this.tofu, this.mist, this.air]) {
      gl.useProgram(p.id);
      UNITS.forEach((n, i) => gl.uniform1i(p.at("u" + n), i));
      gl.uniform2f(p.at("uSize"), W, H);
      gl.uniform3f(p.at("uRange"), DEPTH[0], DEPTH[1] - DEPTH[0], FOCUS);
    }
    // 湯気: 形の元(くり返し模様)、流れ、粗い描き先
    const smooth = (unit: number, wrap: number, min: number) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    };
    smooth(NOISE, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, cloudTile(256));
    gl.generateMipmap(gl.TEXTURE_2D);
    smooth(FLOW, gl.CLAMP_TO_EDGE, gl.LINEAR);
    this.pour();
    smooth(STEAM, gl.CLAMP_TO_EDGE, gl.LINEAR);
    this.frameBuffer = gl.createFramebuffer()!;

    this.empty = gl.createVertexArray()!;
    this.field = this.grid(this.scene, 168, 114);
    this.patch = this.grid(this.tofu, MESH - 1, MESH - 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** 流れの網の目を GPU へ渡す */
  private pour() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + FLOW);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, FLOW_W, FLOW_H, 0, gl.RGBA, gl.FLOAT, this.flow.out);
  }

  private grid(p: Program, nx: number, ny: number): Grid {
    const gl = this.gl, vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const v = new Float32Array((nx + 1) * (ny + 1) * 2), ix = new Uint16Array(nx * ny * 6);
    for (let y = 0, k = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) { v[k++] = x / nx; v[k++] = y / ny; }
    for (let y = 0, k = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const a = y * (nx + 1) + x, b = a + nx + 1;
      ix.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p.id, "aGrid");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: ix.length };
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl, id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id) ?? "link");
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      at: (n) => {
        if (!cache.has(n)) cache.set(n, gl.getUniformLocation(id, n));
        return cache.get(n)!;
      },
    };
  }

  private texture(unit: number, src: ImageBitmap | HTMLCanvasElement, mip: boolean) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    if (src instanceof ImageBitmap) src.close(); else src.width = 0;
  }

  /** 表示の大きさに合わせる。object-fit: cover と同じ切り抜き */
  resize(cssW: number, cssH: number, quality: number) {
    const cover = Math.max(cssW / W, cssH / H);
    // 1.08 はスクロール演出の拡大ぶん(GuideHero)
    const ratio = Math.min((window.devicePixelRatio || 1) * 1.08, 2.5) * quality;
    this.crisp = cover * ratio > 1 ? 1 : 0;
    const w = Math.max(1, Math.round(cssW * ratio)), h = Math.max(1, Math.round(cssH * ratio));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.view = [cssW / cover / 2, -cssH / cover / 2, W / 2, H / 2];
    // 湯気はなめらかなので、4分の1の細かさで描いて引き伸ばす
    const gl = this.gl, mw = Math.max(1, Math.round(w / 4)), mh = Math.max(1, Math.round(h / 4));
    if (mw === this.mistSize[0] && mh === this.mistSize[1]) return;
    this.mistSize = [mw, mh];
    gl.activeTexture(gl.TEXTURE0 + STEAM);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mw, mh, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 画面上の割合(0..1) → 写真の画素。視点の動きでずれた分も戻す */
  toPhoto(u: number, v: number): [number, number] {
    const x = (u * 2 - 1) * this.view[0] + this.view[2], y = (1 - v * 2) * this.view[1] + this.view[3];
    const z = 0.7 + 0.4 * (y / H) - FOCUS;
    return [x - this.gaze.x * z, y - this.gaze.y * z];
  }

  /** そこにある豆腐の番号(1〜)。重なっていれば手前。なければ 0 */
  hit(x: number, y: number) {
    for (let i = TOFU.length - 1; i >= 0; i--) {
      const b = TOFU[i].box;
      if (x > b[0] && x < b[2] && y > b[1] && y < b[3] && inside(x, y, TOFU[i].outline)) return i + 1;
    }
    return 0;
  }

  /** 光と視点を向ける。on=false で元の写真へ戻る */
  shineAt(x: number, y: number, on: boolean) {
    if (on) { this.aim.x = x; this.aim.y = y; }
    this.aim.on = on ? 1 : 0;
  }

  /** 触れる。dx,dy は動いてきた向きと勢い(画素/秒)、power は強さ */
  poke(x: number, y: number, dx: number, dy: number, power: number) {
    this.flow.puff(x, y, 0.55 * Math.min(power, 1));
    const item = this.items[this.hit(x, y) - 1];
    if (!item) return;
    const { top, size, gain } = item, sp = Math.hypot(dx, dy);
    const fast = Math.min(sp / 900, 1), pow = power * gain;
    // 勢いがないとき(タップ)は、触れた所から向こう側へ押す
    const ax = (top[0] - x) / (size[0] / 2), ay = (top[1] - y) / (size[1] / 2);
    const ux = sp > 40 ? dx / sp : ax * 0.7, uy = sp > 40 ? dy / sp : ay * 0.7;
    const push = pow * (8 + 6.5 * fast);
    // 画面の縦は奥行きが縮んで写っているので、縦の動きは小さくする
    const fx = ux * push, fy = uy * push * 0.55;
    const twist = ((x - top[0]) * fy - (y - top[1]) * fx) / 9000 / 6 / (gain * gain);
    this.touch(item, x, y);
    item.jelly.push(fx, fy, pow * (4.4 + 1.6 * (1 - fast)), clamp(twist, -0.02, 0.02), pow * 3.2);
    // となりの豆腐へ: 近いほど強く、少し遅れて、ごく小さく
    for (const [n, gap] of item.next) {
      const o = this.items[n], near = 1 - gap / 80, k = 0.21 * near;
      const ox = o.top[0] - top[0], oy = o.top[1] - top[1], l = Math.hypot(ox, oy) || 1;
      this.touch(o, o.top[0] - (ox / l) * o.size[0] * 0.5, o.top[1] - (oy / l) * o.size[1] * 0.5);
      // 押された向きに、外へ押し出される向きを少し混ぜる
      const hard = Math.min(push, 12) * k;
      o.jelly.push(fx * k + (ox / l) * hard * 0.5, fy * k + (oy / l) * hard * 0.3, pow * 5 * k * 0.8, 0, 0, 0.045 + 0.055 * (1 - near));
    }
  }

  /** 揺れの始まる場所。揺れている途中なら、飛ばずに移す */
  private touch(o: (typeof this.items)[number], x: number, y: number) {
    o.aim = [x, y];
    if (!o.jelly.active) o.jelly.touch = [x, y];
  }

  get busy() {
    const l = this.light, a = this.aim, g = this.gaze;
    return this.flow.active || this.items.some((o) => o.jelly.active || o.split > 0) || Math.abs(l.on - a.on) > 0.002
      || (a.on > 0 && Math.hypot(l.x - a.x, l.y - a.y) > 0.5) || Math.hypot(g.vx, g.vy) > 0.4;
  }

  frame(dt: number) {
    const { gl, light: l, aim, view, gaze: g, hand, items } = this;
    this.clock += dt;
    for (const o of items) {
      const j = o.jelly;
      j.step(dt);
      o.split = j.active ? Math.min(1, o.split + dt / 0.05) : Math.max(0, o.split - dt / 0.12);
      const k = 1 - Math.exp(-dt / 0.05);
      j.touch = [j.touch[0] + (o.aim[0] - j.touch[0]) * k, j.touch[1] + (o.aim[1] - j.touch[1]) * k];
    }
    // 光はなめらかに追いつく
    if (l.on < 0.01 && aim.on) { l.x = aim.x; l.y = aim.y; l.vx = l.vy = 0; }
    [l.x, l.vx] = chase(l.x, l.vx, aim.x, 2 / FOLLOW, dt);
    [l.y, l.vy] = chase(l.y, l.vy, aim.y, 2 / FOLLOW, dt);
    l.on += (aim.on - l.on) * (1 - Math.exp(-dt / (aim.on ? 0.28 : 0.7)));
    // 視点は光よりゆっくり。のぞき込んだ側と逆へ、手前ほど大きくずれる
    const w = 2 / LOOK;
    [g.x, g.vx] = chase(g.x, g.vx, aim.on * clamp((W / 2 - aim.x) / view[0], -1, 1) * LOOK_X, w, dt);
    [g.y, g.vy] = chase(g.y, g.vy, aim.on * clamp((aim.y - H / 2) / view[1], -1, 1) * LOOK_Y, w, dt);
    // 手が通った所の湯気を流す
    if (dt > 0) {
      const on = aim.on > 0, k = 1 - Math.exp(-dt / 0.035);
      const vx = on && hand.on ? (aim.x - hand.x) / dt : 0, vy = on && hand.on ? (aim.y - hand.y) / dt : 0;
      hand.vx += (vx - hand.vx) * k;
      hand.vy += (vy - hand.vy) * k;
      hand.x = aim.x; hand.y = aim.y; hand.on = on;
      if (on) this.flow.stir(aim.x, aim.y, hand.vx, hand.vy, dt);
      if (this.flow.active) { this.flow.step(dt); this.pour(); }
    }

    const start = Math.min(this.clock / 2, 1);
    const slideX = ((l.x - W / 2) / (W / 2)) * 5 * l.on + Math.sin(this.clock * 0.41) * 1.1 * start;
    const slideY = ((l.y - H / 2) / (H / 2)) * 4 * l.on + Math.sin(this.clock * 0.29) * 0.7 * start;
    const shared = (p: Program) => {
      gl.useProgram(p.id);
      gl.uniform4f(p.at("uView"), view[0], view[1], view[2], view[3]);
      gl.uniform4f(p.at("uLight"), l.x, l.y, l.on, this.clock);
      gl.uniform2f(p.at("uSlide"), slideX, slideY);
      gl.uniform2f(p.at("uGaze"), g.x, g.y);
      gl.uniform1f(p.at("uCrisp"), this.crisp);
    };

    // 湯気の濃さを、粗い画面へ
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer);
    gl.viewport(0, 0, this.mistSize[0], this.mistSize[1]);
    shared(this.mist);
    gl.uniform1f(this.mist.at("uTime"), this.clock);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // 写真全体
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const live = items.filter((o) => o.split > 0 && !o.warp), distant = items.filter((o) => o.jelly.active && o.warp);
    const end = (HISTORY - 1) * 4, far = this.far;
    this.act.fill(0);
    live.forEach((o, i) => {
      const { sway, body } = o.jelly;
      this.act[o.id] = o.split;
      this.who.set([(o.box[0] + o.box[2]) / 2, (o.box[1] + o.box[3]) / 2, o.size[0] / 2, o.size[1] / 2], i * 4);
      for (let k = 0; k < 4; k++) { this.close[i * 4 + k] = sway[k]; this.away[i * 4 + k] = sway[end + k]; }
      this.press[i * 2] = body[0]; this.press[i * 2 + 1] = body[end];
    });
    distant.forEach((o, i) => {
      const { sway, body, touch } = o.jelly;
      far.box.set(o.box, i * 4);
      far.top.set([o.top[0], o.top[1], touch[0], touch[1]], i * 4);
      far.base.set([o.pivot[0], o.pivot[1], o.size[0] / 2, o.size[1] / 2], i * 4);
      far.id.set([o.id, o.gain], i * 2);
      for (let k = 0; k < 4; k++) {
        far.sway[i * 8 + k] = sway[k]; far.sway[i * 8 + 4 + k] = sway[end + k];
        far.body[i * 8 + k] = body[k]; far.body[i * 8 + 4 + k] = body[end + k];
      }
    });
    const s = this.scene;
    shared(s);
    gl.uniform1i(s.at("uFar"), distant.length);
    if (distant.length) {
      gl.uniform4fv(s.at("uFarBox"), far.box);
      gl.uniform4fv(s.at("uFarTop"), far.top);
      gl.uniform4fv(s.at("uFarBase"), far.base);
      gl.uniform2fv(s.at("uFarId"), far.id);
      gl.uniform4fv(s.at("uFarSway"), far.sway);
      gl.uniform4fv(s.at("uFarBody"), far.body);
    }
    gl.uniform1i(s.at("uCount"), live.length);
    gl.uniform4fv(s.at("uWho"), this.who);
    gl.uniform4fv(s.at("uClose"), this.close);
    gl.uniform4fv(s.at("uAway"), this.away);
    gl.uniform2fv(s.at("uPress"), this.press);
    gl.uniform1fv(s.at("uActive"), this.act);
    gl.bindVertexArray(this.field.vao);
    gl.drawElements(gl.TRIANGLES, this.field.count, gl.UNSIGNED_SHORT, 0);

    // 揺れている豆腐を、奥から手前へ
    gl.enable(gl.BLEND);
    if (live.length) {
      const p = this.tofu;
      shared(p);
      gl.bindVertexArray(this.patch.vao);
      for (const o of live) {
        gl.uniform4fv(p.at("uSway"), o.jelly.sway);
        gl.uniform4fv(p.at("uBody"), o.jelly.body);
        gl.uniform4f(p.at("uBox"), o.box[0], o.box[1], o.box[2], o.box[3]);
        gl.uniform2f(p.at("uTouch"), o.jelly.touch[0], o.jelly.touch[1]);
        gl.uniform2f(p.at("uTop"), o.top[0], o.top[1]);
        gl.uniform2f(p.at("uPivot"), o.pivot[0], o.pivot[1]);
        gl.uniform2f(p.at("uHalf"), o.size[0] / 2, o.size[1] / 2);
        gl.uniform1f(p.at("uGain"), o.gain);
        gl.uniform1i(p.at("uId"), o.id);
        gl.uniform1f(p.at("uFade"), o.split);
        gl.drawElements(gl.TRIANGLES, this.patch.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    // 湯気は、写真から切り替わったあとにゆっくり立ちはじめる
    const rise = clamp(this.clock / 3.5, 0, 1);
    shared(this.air);
    gl.uniform1f(this.air.at("uAir"), AIR * rise * rise * (3 - 2 * rise));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
