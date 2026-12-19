"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { listPhotoSrcSet } from "@/lib/photo";

type Hue = "brand" | "royal" | "soft";
type Angle = "90" | "45" | "135";

const bg: Record<Hue, string> = {
  brand: "bg-brand",
  royal: "bg-royal",
  soft: "bg-brand-soft",
};

const labelColor: Record<Hue, string> = {
  brand: "text-white/70",
  royal: "text-brand-soft/80",
  soft: "text-on-soft/70",
};

const stripes: Record<Angle, string> = {
  "90": "art-stripes-90",
  "45": "art-stripes-45",
  "135": "art-stripes-135",
};

const fits = {
  cover: "object-cover",
  contain: "object-contain",
  "contain-mobile": "object-contain lg:object-cover",
};

// What next/image picks from when the caller says nothing (unchanged: a new width is
// a new transformation on the Hobby quota, next.config.mjs).
const OPTIMIZER_SIZES = "(min-width: 1024px) 240px, (min-width: 640px) 30vw, 45vw";
// G804: how wide a list card shows, for the /foto srcset. The grid card is ~295 px at
// 1440 (4 columns of 1360 px), half the screen on the phone.
const LIST_SIZES = "(min-width: 1024px) 320px, (min-width: 640px) 33vw, 50vw";

// The striped brand-color stand-in for product photography. When `imageURL` is
// set (real photo), the stripes/label are replaced — and if that photo fails to
// load, the stripes come back instead of a broken-image icon. Aspect ratio is
// owned by the caller so the same block serves 5:7 cards and 4:3 boxes.
export default function ArtPlaceholder({
  hue = "royal",
  angle = "90",
  label,
  imageURL,
  alt = "",
  priority = false,
  sizes,
  fit = "cover",
  blend = false,
  list = false,
}: {
  hue?: Hue;
  angle?: Angle;
  label: string;
  imageURL?: string;
  alt?: string;
  priority?: boolean;
  /** How wide the photo shows, for the optimizer to pick the file (next/image `sizes`). */
  sizes?: string;
  /**
   * "contain" shows the whole product (boxes in the home carousel); "contain-mobile"
   * does it below 1024px only; default crops to fill.
   */
  fit?: keyof typeof fits;
  /** Multiplies the photo over its tray, so a product shot on white loses the white box. */
  blend?: boolean;
  /**
   * G804: foto de lista (card). A foto do /foto vem com 480, 640 e 900 px e o
   * navegador escolhe pelo `sizes`; sem isto, vem só a de 900 (página do produto).
   */
  list?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [imageURL]);

  if (imageURL && !failed && isItemPhoto(imageURL)) {
    return (
      <Image
        src={imageURL}
        alt={alt}
        width={500}
        height={700}
        sizes={sizes ?? OPTIMIZER_SIZES}
        priority={priority}
        onError={() => setFailed(true)}
        className={`h-full w-full ${fits[fit]}${blend ? " mix-blend-multiply" : ""}`}
      />
    );
  }
  if (imageURL && !failed) {
    const srcSet = list ? listPhotoSrcSet(imageURL) : undefined;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={imageURL}
        srcSet={srcSet}
        sizes={srcSet ? (sizes ?? LIST_SIZES) : undefined}
        alt={alt}
        width={500}
        height={700}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onError={() => setFailed(true)}
        className={`h-full w-full ${fits[fit]}${blend ? " mix-blend-multiply" : ""}`}
      />
    );
  }
  return (
    <div className={`relative h-full w-full ${bg[hue]}`}>
      <div className={`absolute inset-0 ${stripes[angle]}`} aria-hidden />
      <div className="absolute inset-0 grid place-items-center p-3">
        <span
          className={`whitespace-pre-line text-center font-pixel text-[8px] leading-relaxed ${labelColor[hue]}`}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

// Real photos uploaded to the backend are full-size JPGs: they go through the
// image optimizer (next.config.mjs). Card art from /img stays as it is.
export function isItemPhoto(url: string): boolean {
  return url.includes("/api/item-photos/");
}
