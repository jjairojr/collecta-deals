"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { preload } from "react-dom";
import { trackSelectPromotion, trackViewPromotion, type Promotion } from "@/lib/promo-analytics";
import type { VitrineImage } from "@/lib/vitrine";
import { ownArt } from "@/lib/vitrine-art";

/** Pixel sizes of the art files (what the art team delivers), per slot. */
const SIZES = {
  faixa_topo: { desktop: [2880, 120], mobile: [1170, 180] },
  banner_home: { desktop: [2720, 800], mobile: [1080, 1080] },
} as const;

/**
 * Lote 186 (G600): smaller widths the faixa is also served in, by the site's own
 * /arte route (lib/vitrine-art.ts). The phone takes the one that fits its screen;
 * the art itself still comes from the Vitrine screen. The home banner stays as it was.
 */
const OWN_WIDTHS: Partial<Record<keyof typeof SIZES, { desktop: number[]; mobile: number[] }>> = {
  faixa_topo: { desktop: [1440], mobile: [640, 828] },
};

/** When the desktop art shows (the <source> below) and when the phone art does. */
const DESKTOP = "(min-width: 640px)";
const MOBILE = "(max-width: 639.98px)";

/**
 * A campaign image from the Vitrine screen, the whole of it one link. Desktop and
 * phone art come as two files; width and height keep the space reserved while it
 * loads. view_promotion fires once it is half on screen, select_promotion on click.
 */
export default function PromoImage({
  image,
  href,
  slot,
  className = "",
  imgClassName = "",
  priority = false,
}: {
  image: VitrineImage;
  href: string;
  slot: keyof typeof SIZES;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  const promo: Promotion = { id: slot, name: image.alt, slot };
  const size = SIZES[slot];
  const own = OWN_WIDTHS[slot];
  const desktop = own ? ownArt(image.desktop, own.desktop, size.desktop[0]) : undefined;
  const mobile = own ? ownArt(image.mobile, own.mobile, size.mobile[0]) : undefined;
  // React does not preload an <img> inside <picture>: ask for it in <head>, with the
  // same srcset and sizes as the tags below, so the browser reuses the same file.
  if (priority && mobile) {
    preload(mobile.src, { as: "image", imageSrcSet: mobile.srcSet, imageSizes: "100vw", fetchPriority: "high", media: MOBILE });
  }
  if (priority && desktop) {
    preload(desktop.src, { as: "image", imageSrcSet: desktop.srcSet, imageSizes: "100vw", fetchPriority: "high", media: DESKTOP });
  }

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackViewPromotion({ id: slot, name: image.alt, slot });
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [slot, image.alt, image.desktop]);

  return (
    <Link ref={ref} href={href} onClick={() => trackSelectPromotion(promo)} className={`block ${className}`}>
      <picture>
        <source
          media={DESKTOP}
          srcSet={desktop?.srcSet ?? image.desktop}
          sizes={desktop ? "100vw" : undefined}
          width={size.desktop[0]}
          height={size.desktop[1]}
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- the art is already sized; next/image would re-encode it */}
        <img
          src={mobile?.src ?? image.mobile}
          srcSet={mobile?.srcSet}
          sizes={mobile ? "100vw" : undefined}
          width={size.mobile[0]}
          height={size.mobile[1]}
          alt={image.alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          className={`block w-full ${imgClassName}`}
        />
      </picture>
    </Link>
  );
}
