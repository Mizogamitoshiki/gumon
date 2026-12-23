// 座標はすべて元の写真の画素(1536×1024、左上が原点)。
// 静止しているときの出力は、計算上も元の写真と同じ値になる。

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uSize;
`;

/** 視点の動き。奥行きの地図に合わせて、手前ほど大きくずらす */
const LOOK = `
uniform sampler2D uDepth;
uniform vec4 uView; // 画面(-1..1) → 写真の画素
uniform vec2 uGaze; // 視点の動き(画素)
uniform vec3 uRange; // 奥行きの下限, 幅, 動かない奥行き
vec4 place(vec2 p, vec2 d) {
  float z = textureLod(uDepth, p / uSize, 0.0).r * uRange.y + uRange.x - uRange.z;
  return vec4((p + d + uGaze * z - uView.zw) / uView.xy, 0.0, 1.0);
}
`;

/** どの豆腐の画素か(1〜。0=豆腐ではない)。番号が大きいほど手前 */
const LABEL = `
uniform sampler2D uMatte;
int labelAt(ivec2 p) { return int(texelFetch(uMatte, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).b * 255.0 / 8.0 + 0.5); }
`;

/** 光の当たり方。写真の反射だけを抜き出し、光の位置に合わせて少しずらして戻す */
const SHINE = `
uniform sampler2D uPhoto, uBase, uGloss, uRelief;
uniform vec4 uLight;   // xy=光の位置 z=効き具合 w=時刻
uniform vec2 uSlide;   // 反射が滑る量(画素)
uniform float uCrisp;  // 1=写真を拡大して描いている

float reliefAt(vec2 p) { return texture(uRelief, p / uSize).r; }

// 豆腐の照りは豆腐の上だけ、餡の照りは餡の上だけで動かす(縁をまたいで拾わない)
float fence(vec2 uv);

// 拡大して描くとき、ブラウザが出す写真と同じ細かさに見えるよう、にじみの少ない補間(Catmull-Rom)で読む
vec3 photoAt(vec2 uv) {
  if (uCrisp < 0.5) return texture(uPhoto, uv, -0.5).rgb;
  vec2 size = vec2(textureSize(uPhoto, 0)), q = uv * size, c = floor(q - 0.5) + 0.5, f = q - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 a = (c - 1.0) / size, b = (c + w2 / w12) / size, d = (c + 2.0) / size;
  vec4 sum = vec4(textureLod(uPhoto, b, 0.0).rgb, 1.0) * w12.x * w12.y
    + vec4(textureLod(uPhoto, vec2(b.x, a.y), 0.0).rgb, 1.0) * w12.x * w0.y
    + vec4(textureLod(uPhoto, vec2(a.x, b.y), 0.0).rgb, 1.0) * w0.x * w12.y
    + vec4(textureLod(uPhoto, vec2(d.x, b.y), 0.0).rgb, 1.0) * w3.x * w12.y
    + vec4(textureLod(uPhoto, vec2(b.x, d.y), 0.0).rgb, 1.0) * w12.x * w3.y;
  return clamp(sum.rgb / sum.a, 0.0, 1.0);
}

vec3 shine(vec2 p, vec2 slip, float lift) {
  vec2 uv = p / uSize;
  vec3 photo = photoAt(uv);
  vec3 base = texture(uBase, uv).rgb;
  float gloss = texture(uGloss, uv).r;
  float own = fence(uv);

  vec2 to = uLight.xy - p;
  float near = exp(-dot(to, to) / (2.0 * 210.0 * 210.0)) * uLight.z;
  const float e = 2.2;
  float h0 = reliefAt(p);
  vec2 grad = vec2(reliefAt(p + vec2(e, 0.0)) - reliefAt(p - vec2(e, 0.0)),
                   reliefAt(p + vec2(0.0, e)) - reliefAt(p - vec2(0.0, e)));

  // 盛り上がった所ほど反射はよく動く
  float bulge = 0.55 + 1.5 * h0 * h0;
  vec2 slide = (uSlide + to * 0.016 * near) * bulge + slip;
  vec2 uv2 = (p - slide) / uSize;
  float keep = min(fence(uv2), own);
  float gloss2 = texture(uGloss, uv2).r * keep;
  gloss *= own;
  vec3 ref = gloss2 * max(photoAt(uv2) - base, 0.0);
  vec3 under = photo - gloss * max(photo - base, 0.0);

  // ゆっくりした揺らぎ。場所ごとに位相をずらし、全体が一度に明滅しないようにする
  float breath = sin(uLight.w * 0.83 + p.x * 0.0061 - p.y * 0.0087) * sin(uLight.w * 0.47 - p.x * 0.0042 + 1.7);
  float power = 1.0 + lift + near * 0.75 - uLight.z * 0.14 + breath * 0.10 * smoothstep(0.0, 2.0, uLight.w);
  vec3 col = under + ref * min(power, 1.0);
  // 強める分は、明るい所ほど控えめに足す(白く飛ばさず、湯気ごしの暖かい光にする)
  col += ref * max(power - 1.0, 0.0) * (1.0 - 0.72 * smoothstep(0.35, 1.0, col)) * vec3(1.0, 0.95, 0.84);

  // 光が近い所にだけ生まれる、細かな新しい照り
  vec3 n = normalize(vec3(-grad * 8.0, 1.0));
  vec3 l = normalize(vec3(to, 130.0));
  float s = pow(max(dot(n, normalize(l + vec3(0.0, 0.0, 0.9))), 0.0), 26.0);
  float wet = smoothstep(0.03, 0.10, length(grad)) * (1.0 - gloss2) * smoothstep(0.46, 0.64, h0);
  vec3 glint = vec3(1.0, 0.84, 0.66) * s * wet * near * 0.62;
  return 1.0 - (1.0 - min(col, 1.0)) * (1.0 - glint);
}
`;

export const HISTORY_GLSL = (n: number) => `
uniform vec4 uSway[${n}], uBody[${n}];
void pastAt(float delay, out vec4 sway, out vec4 body) {
  float f = clamp(delay, 0.0, ${n - 1}.0);
  int i = int(min(floor(f), ${n - 2}.0));
  sway = mix(uSway[i], uSway[i + 1], f - float(i));
  body = mix(uBody[i], uBody[i + 1], f - float(i));
}
`;

/**
 * 豆腐の中の1点が、揺れでどれだけ動くか。u=餡からの高さ(0〜1)
 * sway=中ほどxy と上面zw のずれ、body=つぶれ・ねじれ・くぼみ
 */
const WOBBLE = `
vec2 wobble(vec2 p, float u, vec4 sway, vec4 body, vec2 top, vec2 pivot, vec2 halfSize, vec2 touch, float gain, out float dent) {
  // 底0・中m・上t を通る曲線。まっすぐ傾かず、しなる
  vec2 d = sway.xy * 4.0 * u * (1.0 - u) + sway.zw * u * (2.0 * u - 1.0);
  // つぶれた分だけ横へふくらむ
  d.y += body.x * u;
  vec2 r = (p - pivot) / halfSize;
  float belly = 2.2 * u * (1.0 - u) + 0.35 * u;
  d += vec2(r.x, r.y * 0.45) * body.x * 0.42 * belly;
  // ねじれ
  vec2 c = p - top;
  d += vec2(-c.y * 1.5, c.x * 0.6) * body.y * u;
  // 触れた所のくぼみ
  vec2 k = (p - touch) / gain;
  dent = body.z * exp(-dot(k * vec2(1.0, 1.5), k * vec2(1.0, 1.5)) / (2.0 * 46.0 * 46.0)) * smoothstep(0.1, 0.5, u);
  d.y += dent;
  return d;
}
`;

// ---- 写真全体(餡・器・止まっている豆腐・奥のぼけた豆腐) ----
/** n=切り抜いて動かす豆腐の数、far=まわりごと揺らす奥の豆腐の数、mesh=高さの網の目の点の数 */
export const SCENE_VS = (n: number, far: number, mesh: number) => HEAD + LOOK + WOBBLE + `
uniform int uCount;                   // 揺れている豆腐だけが前から詰めて入る
uniform vec4 uWho[${n}];              // 中心xy, 半径zw
uniform vec4 uClose[${n}], uAway[${n}]; // そばの餡が受ける揺れ / 離れた餡に遅れて届く揺れ
uniform vec2 uPress[${n}];            // つぶれ(そば, 離れた所)
uniform int uFar;
uniform vec4 uFarBox[${far}], uFarTop[${far}], uFarBase[${far}]; // 四角 / 上面の中心・触れた所 / 底の中心・半径
uniform vec2 uFarId[${far}];          // 番号, 大きさ
uniform vec4 uFarSway[${far * 2}], uFarBody[${far * 2}]; // 触れた所, 遅れて届く所
uniform sampler2D uRise;
in vec2 aGrid;
out vec2 vPos, vPull, vTop, vTilt;
float riseAt(vec2 q, int id) {
  vec2 s = clamp(q, 0.0, 1.0) * ${mesh - 1}.0, f = fract(s);
  ivec2 i = ivec2(floor(s)), o = ivec2(0, (id - 1) * ${mesh}), m = ivec2(${mesh - 1});
  float a = texelFetch(uRise, i + o, 0).r, b = texelFetch(uRise, min(i + ivec2(1, 0), m) + o, 0).r;
  float c = texelFetch(uRise, min(i + ivec2(0, 1), m) + o, 0).r, d = texelFetch(uRise, min(i + 1, m) + o, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec2 p = mix(vec2(-64.0), uSize + 64.0, aGrid), move = vec2(0.0);
  vPos = p;
  vPull = vTop = vTilt = vec2(0.0);
  for (int i = 0; i < uCount; i++) {
    // 餡: 豆腐に押されて、近いほど大きく、遠いほど遅れて動く
    float d = clamp((length((p - uWho[i].xy) / uWho[i].zw) - 0.82) * min(uWho[i].z, uWho[i].w) / 90.0, 0.0, 1.0);
    float w = (1.0 - d) * (1.0 - d);
    vec4 sway = mix(uClose[i], uAway[i], d);
    vPull += (sway.xy * 0.16 + vec2(0.0, mix(uPress[i].x, uPress[i].y, d) * 0.10)) * w;
    vTop += sway.zw * w;
  }
  for (int i = 0; i < uFar; i++) {
    vec2 q = (p - uFarBox[i].xy) / (uFarBox[i].zw - uFarBox[i].xy);
    if (q != clamp(q, 0.0, 1.0)) continue;
    float u = riseAt(q, int(uFarId[i].x)), late = min(distance(p, uFarTop[i].zw) / (uFarBase[i].z * 2.0), 1.0), dent;
    vec4 sway = mix(uFarSway[i * 2], uFarSway[i * 2 + 1], late), body = mix(uFarBody[i * 2], uFarBody[i * 2 + 1], late);
    move += wobble(p, u, sway, body, uFarTop[i].xy, uFarBase[i].xy, uFarBase[i].zw, uFarTop[i].zw, uFarId[i].y, dent);
    vTilt += (sway.zw - sway.xy * 0.4) * u;
  }
  gl_Position = place(p, move);
}`;

/** n=豆腐ぜんぶの数 */
export const SCENE_FS = (n: number) => HEAD + LABEL + SHINE + `
uniform sampler2D uPlate, uForm;
uniform float uActive[${n + 1}]; // 豆腐ごとに 0=静止(写真そのまま) 1=豆腐と背後を分けて描く
uniform int uCount;
in vec2 vPos, vPull, vTop, vTilt;
out vec4 frag;
float fence(vec2 uv) {
  if (uCount == 0) return 1.0;
  return 1.0 - uActive[labelAt(ivec2(uv * uSize))] * texture(uMatte, uv).r;
}
void main() {
  vec2 p = vPos, slip = vec2(0.0);
  float shade = 1.0, lift = 0.0;
  if (uCount > 0) {
    p -= vPull;
    slip = -vTop * 0.35;
    lift = clamp(length(vTop) * 0.05, 0.0, 0.35);
    float d = texture(uForm, p / uSize).r;
    if (d < 0.4) {
      // 豆腐が寄った側の足もとは、わずかに暗くなる
      vec2 g = vec2(texture(uForm, (p + vec2(3.0, 0.0)) / uSize).r - texture(uForm, (p - vec2(3.0, 0.0)) / uSize).r,
                    texture(uForm, (p + vec2(0.0, 3.0)) / uSize).r - texture(uForm, (p - vec2(0.0, 3.0)) / uSize).r);
      shade = 1.0 - clamp(dot(g, vTop) * 0.21, -0.04, 0.12) * (1.0 - smoothstep(0.02, 0.35, d));
    }
  }
  // 奥の豆腐: 傾きに合わせて照りが滑り、わずかに明るさが変わる
  slip -= vTilt * 0.34;
  lift += clamp((-vTilt.x * 0.4 - vTilt.y) * 0.022, -0.16, 0.34);
  vec3 col = shine(p, slip, lift);
  if (uCount > 0) {
    float act = uActive[labelAt(ivec2(p))];
    if (act > 0.0) {
      vec2 m = texture(uMatte, p / uSize).rg;
      // 上に豆腐を重ねたとき、切り替わりの途中でも明るさが変わらない混ぜ方
      float k = act >= 1.0 ? 1.0 : act * (1.0 - m.r) / (1.0 - act * m.r);
      if (m.g > 0.0) col = mix(col, texture(uPlate, p / uSize).rgb, m.g * k);
    }
  }
  frag = vec4(col * shade, 1.0);
}`;

// ---- 豆腐1個 ----
/** mesh=網の目の点の数(1辺) */
export const TOFU_VS = (n: number, mesh: number) => HEAD + LOOK + WOBBLE + HISTORY_GLSL(n) + `
uniform vec4 uBox;   // 左上xy,右下zw
uniform vec2 uTouch, uTop, uPivot, uHalf;
uniform float uGain; // 豆腐の大きさ(1 が基準)
uniform int uId;     // 何番目の豆腐か(1〜)
uniform sampler2D uRise;
in vec2 aGrid;
out vec2 vPos, vTo;
out vec4 vMove; // xy=上面のずれ z=この点の動いた量 w=くぼみの深さ
void main() {
  vec2 p = mix(uBox.xy, uBox.zw, aGrid);
  float u = texelFetch(uRise, ivec2(aGrid * ${mesh - 1}.0 + 0.5) + ivec2(0, (uId - 1) * ${mesh}), 0).r;
  vec4 sway, body;
  // 触れた所から離れるほど、少し遅れて揺れる
  float away = distance(p, uTouch) / (uHalf.x * 2.0);
  pastAt(away * 7.5, sway, body);

  float dent;
  vec2 d = wobble(p, u, sway, body, uTop, uPivot, uHalf, uTouch, uGain, dent);
  vPos = p;
  vTo = p + d;
  vMove = vec4(sway.zw - sway.xy * 0.4, length(d), dent);
  gl_Position = place(p, d);
}`;

export const TOFU_FS = HEAD + LABEL + SHINE + `
uniform sampler2D uForm;
uniform float uFade;
uniform int uId;
in vec2 vPos, vTo;
in vec4 vMove;
out vec4 frag;
// 画素の境目がぎざぎざにならないよう、まわり4画素の番号を混ぜる
float blend(vec2 p, bool ahead) {
  vec2 q = p - 0.5, f = fract(q);
  ivec2 i = ivec2(floor(q));
  ivec4 l = ivec4(labelAt(i), labelAt(i + ivec2(1, 0)), labelAt(i + ivec2(0, 1)), labelAt(i + 1));
  vec4 k = ahead ? vec4(greaterThan(l, ivec4(uId))) : vec4(equal(l, ivec4(uId)));
  return mix(mix(k.x, k.y, f.x), mix(k.z, k.w, f.x), f.y);
}
float fence(vec2 uv) { return labelAt(ivec2(uv * uSize)) == uId ? smoothstep(0.55, 1.0, texture(uMatte, uv).r) : 0.0; }
void main() {
  vec2 uv = vPos / uSize;
  float a = texture(uMatte, uv).r;
  if (a <= 0.004) discard;
  a *= blend(vPos, false);
  float moved = clamp(vMove.z * 0.5, 0.0, 1.0);
  // 手前にある豆腐の上には出ない
  if (moved > 0.0) a *= 1.0 - blend(vTo, true) * texture(uMatte, vTo / uSize).r;
  if (a <= 0.004) discard;
  vec2 at = vPos;
  if (a < 0.985) {
    // 縁の画素には背後の色が混じっている。少し内側の色を使い、動いた先で浮かないようにする
    vec2 g = vec2(texture(uMatte, uv + vec2(2.5, 0.0) / uSize).r - texture(uMatte, uv - vec2(2.5, 0.0) / uSize).r,
                  texture(uMatte, uv + vec2(0.0, 2.5) / uSize).r - texture(uMatte, uv - vec2(0.0, 2.5) / uSize).r);
    at += normalize(g + 1e-5) * (1.0 - a) * 3.2 * moved;
  }
  // 傾きに合わせて、上面の照りが滑り、面ごとの明るさが少し変わる
  float side = (texture(uForm, uv).g - 0.5) * 2.0;
  float top = 1.0 - abs(side);
  vec2 tilt = vMove.xy;
  float lift = clamp((-tilt.x * 0.4 - tilt.y) * 0.022 * top, -0.16, 0.34);
  vec3 col = shine(at, -tilt * 0.34 * top, lift);
  float shade = 1.0 + clamp(-side * tilt.x * 0.010 + top * (-tilt.x * 0.3 - tilt.y) * 0.004 - vMove.w * 0.012, -0.10, 0.08);
  // 陰る側は灰色に沈めず、豆腐を通った光のように暖かく深くする
  vec3 lit = pow(clamp(col, 0.0, 1.0), 1.0 + (1.0 - shade) * vec3(0.9, 2.0, 3.0));
  frag = vec4(lit * a, a) * uFade;
}`;

// ---- 湯気 ----
const FULL = `
void main() {
  vec2 c = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vAt = c * 0.5 + 0.5;
  gl_Position = vec4(c, 0.0, 1.0);
}`;

/** 粗い画面に湯気の濃さだけを描く(なめらかなので粗くてよい) */
export const STEAM_VS = HEAD + `out vec2 vAt;` + FULL;
export const STEAM_FS = HEAD + `
uniform sampler2D uNoise, uFlow;
uniform vec4 uView;
uniform vec2 uGaze;
uniform float uTime;
in vec2 vAt;
out vec4 frag;

// 流れの網の目は粗いので、角が出ない補間(B スプライン)で読む
vec4 flowAt(vec2 p) {
  vec2 size = vec2(textureSize(uFlow, 0)), q = p / uSize * size - 0.5, f = fract(q), i = q - f;
  vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, d = f * f * f / 6.0;
  vec2 b = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, c = 1.0 - a - b - d;
  vec2 g0 = a + b, g1 = c + d, h0 = (i - 0.5 + b / g0) / size, h1 = (i + 1.5 + d / g1) / size;
  return mix(mix(textureLod(uFlow, vec2(h1.x, h1.y), 0.0), textureLod(uFlow, vec2(h0.x, h1.y), 0.0), g0.x),
             mix(textureLod(uFlow, vec2(h1.x, h0.y), 0.0), textureLod(uFlow, vec2(h0.x, h0.y), 0.0), g0.x), g0.y);
}

// 薄い布が折れながら昇るような湯気。nap=布の大きさ rise=昇る速さ
float veil(vec2 p, vec2 nap, float rise, float seed) {
  vec2 n = p / nap + vec2(seed, uTime * rise);
  vec2 w = texture(uNoise, n * vec2(0.085, 0.05) + vec2(0.0, uTime * 0.007)).rg - 0.5;
  vec2 k = texture(uNoise, n * vec2(0.19, 0.11) + w * 0.3 + seed).gb - 0.5;
  n += w * vec2(2.3, 0.8) + k * vec2(0.62, 0.3);
  // 厚い所と薄い所、その中にできるやわらかい折れ目
  float body = smoothstep(0.30, 0.82, texture(uNoise, n * vec2(0.072, 0.034) + 0.37).a);
  float crease = texture(uNoise, n * vec2(0.115, 0.045)).b;
  float fold = 1.0 - abs(crease * 2.0 - 1.0);
  float thin = texture(uNoise, n * vec2(0.26, 0.10) + 0.61).r;
  fold = smoothstep(0.10, 1.0, fold);
  return body * (0.18 + 0.82 * fold * fold) * (0.55 + 0.9 * thin);
}
void main() {
  vec2 p = (vAt * 2.0 - 1.0) * uView.xy + uView.zw;
  vec4 flow = flowAt(p);
  vec2 q = p - flow.xy;
  // 手前と奥の2枚。視点の動きで少しずれる
  float far = veil(q - uGaze * 0.05, vec2(150.0, 190.0), 0.16, 0.0);
  float near = veil(q - uGaze * 0.55, vec2(270.0, 330.0), 0.12, 3.7);
  // 餡の面から立ち、昇るほど広がって消える
  float up = 1.0 - smoothstep(620.0, 1000.0, p.y);
  float puff = texture(uNoise, vec2(p.x / 2300.0 + 0.2, p.y / 5200.0 + uTime * 0.008)).r;
  float amount = up * (0.35 + 0.65 * smoothstep(0.30, 0.62, puff)) * (0.72 + 0.28 * (1.0 - smoothstep(120.0, 620.0, p.y)));
  float d = (far * 0.75 + near * 0.95) * amount;
  // かき混ぜられた所は、薄くほどけてから戻る
  d *= 1.0 - 0.35 * clamp(flow.z, 0.0, 1.0);
  // 濃い所ほど伸びをゆるめ、下の料理が透けて見えるようにする
  frag = vec4(1.0 - exp(-1.25 * max(d, 0.0)));
}`;

/** 湯気を写真に重ねる */
export const AIR_FS = HEAD + `
uniform sampler2D uSteam;
uniform vec4 uView, uLight;
uniform float uAir;
in vec2 vAt;
out vec4 frag;
void main() {
  vec2 p = (vAt * 2.0 - 1.0) * uView.xy + uView.zw, to = p - uLight.xy;
  float d = texture(uSteam, vAt).r;
  float lit = 1.0 + 0.30 * exp(-dot(to, to) / (2.0 * 230.0 * 230.0)) * uLight.z;
  // 8bit の段差が見えないよう、ごく細かい粒を混ぜる
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  float a = clamp(d * uAir * lit + grain / 255.0 * step(0.002, d), 0.0, 0.6);
  frag = vec4(vec3(1.0, 0.957, 0.905) * a, a);
}`;
