// サイトで実際に使う文字だけを抜き出した Noto Serif JP / Noto Sans JP を作る。
// npm run dev / npm run build の pre フックで sync-menu.mjs の直後に動く
// (npm run build:fonts で単独実行も可)。
//
// 経緯: 以前は Google Fonts の分割配信(124分割)のうち「latin」1枚だけを置いて
// いたため、日本語の字形が1つも無く、日本語はすべて端末の書体で表示されていた。
// 分割配信をそのまま使うと1ページで1MBを超えるので、1書体1ファイルに抜き出す。
//
// CMS の品書きに新しい漢字が増えても、*.generated.ts を毎回読み直すので欠けない。
// 開発中(next dev の起動後)に新しい漢字を足したときは npm run build:fonts を実行する。
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = join(ROOT, "src/app/fonts");

const FONTS = [
  { source: "NotoSerifJP-wght.ttf", out: "noto-serif-jp.woff2" },
  { source: "NotoSansJP-wght.ttf", out: "noto-sans-jp.woff2" },
];

// layout.tsx の weight と揃える
const WEIGHT = { min: 300, max: 700 };

// ブラウザが既定で使う機能と、CSS で使っている字詰め・等幅数字・縦書きだけを残す
// (異体字など、使わない機能のための字形を持ち込まないため)
const FEATURES = [
  "ccmp", "locl", "mark", "mkmk", "calt", "clig", "liga", "rlig", "kern",
  "palt", "halt", "chws", "tnum", "lnum",
  "vert", "vrt2", "vpal", "vhal", "vchw", "vkrn",
];

// 使用の有無にかかわらず必ず入れる範囲(英数字・かな)。ほかの記号や漢字は使っていれば入る
const ALWAYS = [[0x20, 0x7e], [0x3041, 0x3096], [0x30a1, 0x30fc]];

const chars = new Set();
const add = (text) => {
  for (const c of text) chars.add(c);
};

// 日本語のコメントが多いので、画面に出うる文字列(リテラルと JSX の本文)だけを拾う
const addScript = (file, text) => {
  const visit = (node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
};

for (const [from, to] of ALWAYS) {
  for (let cp = from; cp <= to; cp++) add(String.fromCodePoint(cp));
}
for (const name of await readdir(join(ROOT, "src"), { recursive: true })) {
  const file = join(ROOT, "src", name);
  if (/\.tsx?$/.test(file)) addScript(file, await readFile(file, "utf8"));
  else if (/\.css$/.test(file)) add((await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, ""));
}

const text = [...chars].sort().join("");
await mkdir(OUT_DIR, { recursive: true });
await Promise.all(
  FONTS.map(async ({ source, out }) => {
    const font = await subsetFont(await readFile(join(ROOT, "assets/fonts", source)), text, {
      targetFormat: "woff2",
      variationAxes: { wght: WEIGHT },
      keepFeatures: FEATURES,
    });
    await writeFile(join(OUT_DIR, out), font);
    console.log(`[build-fonts] ${out}: ${chars.size}字 ${Math.round(font.length / 1024)}KB`);
  }),
);
