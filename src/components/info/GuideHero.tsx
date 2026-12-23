"use client";

import Image from "next/image";
import { useRef, type ReactNode } from "react";
import { gsap, useGSAP } from "@/lib/gsap-setup";
import styles from "./GuideHero.module.css";

export default function GuideHero({ title, intro, photo, alt, jump, overlay }: {
  title: string; intro: string; photo: string; alt: string; jump: string;
  /** 写真の真上に同じ大きさで重ねるもの(canvas)。写真と一緒に拡大縮小する */
  overlay?: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from("h1 span, p", {
        y: 18, opacity: 0, duration: 1, stagger: 0.12, ease: "power3.out",
      });
      gsap.from("img, canvas", {
        scale: 1.08, duration: 1.2, ease: "power2.out",
        scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
      });
    }, root);
    return () => mm.revert();
  }, { scope: root });

  return (
    <header ref={root} className={styles.hero}>
      <div className={styles.photo}>
        <Image src={photo} alt={alt} fill priority sizes="(max-width: 860px) 100vw, 62vw" quality={85} />
        {overlay}
      </div>
      <div className={styles.copy}>
        <div className={styles.place}>大阪・貝塚セルシー　／　中国料理 愚問</div>
        <h1><span>{title}</span></h1>
        <p>{intro}</p>
        <a className={styles.jump} href="#details">
          {jump}
          <svg viewBox="0 0 16 18" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M8 1v15m-6-6 6 6 6-6" />
          </svg>
        </a>
      </div>
    </header>
  );
}
