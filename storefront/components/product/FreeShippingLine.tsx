import Link from "next/link";

// The free shipping line under the price of every product page (lote 164): the hero seal in
// a smaller size (Designer, design.md "Lote 164"), with a 3px border and shadow, 15px bold
// and only as wide as its text, so it never looks like the ADICIONAR button. The text comes
// whole from productFreeShippingLine (the server's minimum), which already leaves the line
// out without a minimum (at any price: no ceiling since #226). Tapping it opens /frete.
export default function FreeShippingLine({ text }: { text: string }) {
  const rest = text.replace(/^Frete grátis\s*/i, "");
  return (
    <Link
      href="/frete"
      data-linha-frete
      className="arcade-press sticker mt-3 inline-flex w-fit max-w-full items-center self-start rounded-[8px] border-[3px]! bg-brand px-3 py-2 font-display text-[15px] font-bold leading-tight text-outline"
      style={{ ["--sh" as string]: "3px" }}
    >
      <span>
        <span className="font-extrabold uppercase">Frete grátis</span> {rest}
        <span aria-hidden="true"> ›</span>
      </span>
    </Link>
  );
}
