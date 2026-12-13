import Link from "next/link";

// The free shipping seal at the top of the home hero (lote 164, G526). Jairo wanted the
// rule inside the hero, big and in reading type, like the "Original e lacrado" stickers
// of the ads. The text comes whole from freeShippingBanner (server values); the seal only
// splits off "Frete grátis" to show it larger, and ends with " ›", the sign the site uses
// for a tap ("VER HORARIO ›"). Tapping it opens /frete.
//   tone "brand": pink seal, for the blue hero and the blue carousel.
//   tone "soft":  light pink seal, for the pink carousel, where pink would blend in.
export default function FreeShippingSeal({ text, tone = "brand" }: { text: string; tone?: "brand" | "soft" }) {
  const rest = text.replace(/^Frete grátis\s*/i, "");
  const bg = tone === "soft" ? "bg-brand-soft" : "bg-brand";
  return (
    <Link
      href="/frete"
      data-selo-frete
      className={`arcade-press sticker inline-block max-w-full rounded-[12px] px-4 py-2.5 text-outline sm:px-5 sm:py-3 ${bg}`}
      style={{ ["--sh" as string]: "5px" }}
    >
      <span className="block font-display text-[24px] font-extrabold uppercase leading-none sm:text-[28px]">
        Frete grátis
      </span>{" "}
      {rest && (
        <span className="mt-1 block font-display text-[17px] font-bold leading-tight text-balance sm:text-[19px]">
          {rest}
          <span aria-hidden="true"> ›</span>
        </span>
      )}
    </Link>
  );
}
