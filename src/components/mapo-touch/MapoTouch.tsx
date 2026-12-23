"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/lib/gsap-setup";
import type { MapoScene } from "./engine";
import styles from "./MapoTouch.module.css";

/** 案内を出したかどうかの記録(同じ訪問のあいだは1回だけ) */
const TOLD = "gumon-mapo-hint";

/**
 * 写真の上に重ねる「触れる麻婆豆腐」。
 * 下にある普通の写真はそのまま残し、準備ができたときだけ静かに重ねる。
 * WebGL2 が使えない・動きを減らす設定・通信量節約のときは、何もせず写真のまま。
 */
export default function MapoTouch() {
  const ref = useRef<HTMLCanvasElement>(null);
  const hint = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = ref.current!, note = hint.current!, area = canvas.parentElement!.parentElement!;
    const img = area.querySelector("img");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!img || calm.matches || saver) return;

    let scene: MapoScene | null = null, dead = false, seen = false, ticking = false;
    let quality = 1, tune = true, sum = 0, count = 0, slow = 0, skip = false, last = 0;
    const off = new AbortController(), on = { signal: off.signal, passive: true } as const;

    const fit = () => scene?.resize(area.clientWidth, area.clientHeight, quality);
    const tick = (time: number) => {
      if (!scene) return;
      const gap = time - last;
      // 触っていない間は動きがごくゆっくりなので、半分の回数だけ描く
      skip = !scene.busy && !skip;
      if (skip) return;
      last = time;
      scene.frame(Math.min(Math.max(gap, 0), 0.05));
      // 描画が追いつかない端末では、細かさを落として滑らかさを守る。
      // 一度きりの引っかかりでは下げない(長い間隔は上限で切り、平均で見る)
      if (!scene.busy || !tune) return;
      sum += Math.min(gap, 0.05);
      if (++count < 45) return;
      const mean = sum / count;
      sum = count = 0;
      if (mean < 0.024) return;
      // 細かさを落としても変わらないなら、原因は描画ではない(省電力で毎秒 30 回の端末など)。元に戻す
      if (slow && mean > slow * 0.85) { quality = 1; tune = false; } else if (quality > 0.55) quality *= 0.8; else tune = false;
      slow = mean;
      fit();
    };
    const update = () => {
      const run = !!scene && seen && !document.hidden;
      if (run === ticking) return;
      ticking = run;
      if (run) { last = gsap.ticker.time; gsap.ticker.add(tick); } else gsap.ticker.remove(tick);
    };
    const stop = () => {
      dead = true;
      seen = false;
      update();
      off.abort();
      watch.disconnect();
      size.disconnect();
      delete canvas.dataset.ready;
      tell.kill();
      delete note.dataset.on;
      area.style.touchAction = "";
    };

    // ---- 案内 ----
    // 湯気が立ちはじめたころに一度だけ出し、豆腐に触れたら消す
    const tell = gsap.delayedCall(1.6, () => {
      try {
        if (sessionStorage.getItem(TOLD)) return;
        sessionStorage.setItem(TOLD, "1");
      } catch { /* 記録できない設定でも、案内は出す */ }
      note.dataset.on = "";
    }).pause();
    const poke = (x: number, y: number, dx: number, dy: number, power: number) => {
      scene!.poke(x, y, dx, dy, power);
      if (!scene!.hit(x, y)) return;
      tell.kill();
      delete note.dataset.on;
    };

    // ---- 触る ----
    let px = 0, py = 0, pt = 0, vx = 0, vy = 0, was = 0; // was=いま触れている豆腐(0=なし)
    let finger: { id: number; x: number; y: number; t: number; side: boolean } | null = null;
    const where = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return scene!.toPhoto((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    };
    const track = (e: PointerEvent, x: number, y: number) => {
      const dt = Math.max((e.timeStamp - pt) / 1000, 0.004);
      if (dt > 0.12) { vx = vy = 0; } else {
        const k = 1 - Math.exp(-dt / 0.03);
        vx += ((x - px) / dt - vx) * k;
        vy += ((y - py) / dt - vy) * k;
      }
      px = x; py = y; pt = e.timeStamp;
    };
    let travel = 0;
    const stroke = (x: number, y: number, step: number) => {
      const hit = scene!.hit(x, y);
      if (hit && hit !== was) { poke(x, y, vx, vy, 1); travel = 0; }
      // 豆腐の上をなで続けたときは、少し進むごとに小さく応える
      else if (hit && (travel += step) > 110) { poke(x, y, vx, vy, 0.4); travel = 0; }
      was = hit;
    };
    const down = (e: PointerEvent) => {
      if (!scene) return;
      const [x, y] = where(e);
      px = x; py = y; pt = e.timeStamp; vx = vy = 0;
      if (e.pointerType === "touch") { finger = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, side: false }; return; }
      if (e.button === 0) poke(x, y, 0, 0, 1.25);
    };
    const move = (e: PointerEvent) => {
      if (!scene) return;
      if (e.pointerType === "touch") {
        if (!finger || finger.id !== e.pointerId) return;
        const dx = Math.abs(e.clientX - finger.x), dy = Math.abs(e.clientY - finger.y);
        // 横になぞったと分かるまでは反応しない(縦はページのスクロール)
        if (!finger.side) { if (dx < 8 || dx < dy * 1.2) return; finger.side = true; was = 0; }
      }
      const [x, y] = where(e), step = Math.hypot(x - px, y - py);
      track(e, x, y);
      scene.shineAt(x, y, true);
      stroke(x, y, step);
    };
    const up = (e: PointerEvent) => {
      if (!scene || e.pointerType !== "touch" || !finger || finger.id !== e.pointerId) return;
      const tap = !finger.side && e.timeStamp - finger.t < 600 && Math.hypot(e.clientX - finger.x, e.clientY - finger.y) < 10;
      finger = null; was = 0;
      if (tap) {
        const [x, y] = where(e);
        scene.shineAt(x, y, true);
        poke(x, y, 0, 0, 1.25);
      }
      rest.restart(true);
    };
    const leave = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        if (e.type === "pointercancel") { finger = null; rest.restart(true); }
        return;
      }
      was = 0;
      scene?.shineAt(0, 0, false);
    };
    // 指を離したあと、少し余韻を残してから照りを戻す
    const rest = gsap.delayedCall(1.4, () => scene?.shineAt(0, 0, false)).pause();

    const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; update(); }, { rootMargin: "0px" });
    const size = new ResizeObserver(fit);

    const start = async () => {
      try {
        if (!img.complete) await new Promise((r) => img.addEventListener("load", r, { once: true, signal: off.signal }));
        await img.decode().catch(() => {});
        const { MapoScene } = await import("./engine");
        const s = await MapoScene.create(canvas, img);
        if (dead) return s?.dispose();
        if (!s) return;
        scene = s;
      } catch {
        return; // 読み込めなければ写真のまま
      }
      canvas.addEventListener("webglcontextlost", stop, { signal: off.signal });
      calm.addEventListener("change", () => calm.matches && stop(), { signal: off.signal });
      document.addEventListener("visibilitychange", update, on);
      area.addEventListener("pointerdown", down, on);
      area.addEventListener("pointermove", move, on);
      area.addEventListener("pointerup", up, on);
      area.addEventListener("pointercancel", leave, on);
      area.addEventListener("pointerleave", leave, on);
      area.style.touchAction = "pan-y pinch-zoom";
      fit();
      size.observe(area);
      scene.frame(0);
      canvas.dataset.ready = "";
      tell.restart(true);
      watch.observe(area);
    };
    // 最初の表示と文字の登場を邪魔しないよう、手が空いてから準備する
    const idle = "requestIdleCallback" in window
      ? window.requestIdleCallback(start, { timeout: 2500 })
      : (setTimeout(start, 600) as unknown as number);

    return () => {
      if ("cancelIdleCallback" in window) window.cancelIdleCallback(idle); else clearTimeout(idle);
      rest.kill();
      stop();
      scene?.dispose();
      scene = null;
    };
  }, []);

  return (
    <div className={styles.layer} aria-hidden="true">
      <canvas ref={ref} className={styles.canvas} />
      <span ref={hint} className={styles.hint}>触れてみてください</span>
    </div>
  );
}
