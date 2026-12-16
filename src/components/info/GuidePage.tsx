import type { ReactNode } from "react";
import Image from "next/image";
import { SITE_URL, pageMetadata } from "@/lib/site";
import BreadcrumbJsonLd from "@/components/BreadcrumbJsonLd";
import styles from "./GuideHero.module.css";

type Guide = Parameters<typeof pageMetadata>[0] & { photo: string; alt: string };

export function guideMetadata(guide: Guide) {
  const meta = pageMetadata(guide);
  const image = { url: guide.photo, alt: guide.alt };
  return {
    ...meta,
    openGraph: { ...meta.openGraph, images: [image] },
    twitter: { ...meta.twitter, images: [image] },
  };
}

export function GuidePage({ guide, name, children }: {
  guide: Guide; name: string; children: ReactNode;
}) {
  const url = SITE_URL + guide.path;
  const data = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": url + "#webpage",
    url, name: guide.title, description: guide.description, inLanguage: "ja",
    isPartOf: { "@id": SITE_URL + "/#website" },
    about: { "@id": SITE_URL + "/#restaurant" },
    primaryImageOfPage: {
      "@type": "ImageObject", contentUrl: SITE_URL + guide.photo, caption: guide.alt,
    },
  };
  return (
    <main className="gm-cine-main">
      <BreadcrumbJsonLd trail={[{ name, path: guide.path }]} />
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
      {children}
    </main>
  );
}

export function DetailPhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <figure className={styles.detail}>
      <Image src={src} alt={alt} width={720} height={900}
        sizes="(max-width: 860px) 88vw, 460px" />
    </figure>
  );
}
