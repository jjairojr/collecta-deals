"use client";

import Link from "next/link";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { trackRemoveFromCart } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { lineKey } from "@/lib/cart-add";
import type { CartLine } from "@/lib/types";

const SHOP: Record<CartLine["kind"], { href: string; label: string }> = {
  single: { href: "/singles", label: "VER CARTAS" },
  sealed: { href: "/selado", label: "VER SELADOS" },
  accessory: { href: "/acessorios", label: "VER ACESSORIOS" },
};

// O que esgotou dentro do carrinho: diz qual é e deixa tirar. Sem mais nada para
// comprar, leva à lista do mesmo tipo de produto.
export default function SoldOutLines() {
  const { lines, soldOut, remove } = useCart();
  if (soldOut.length === 0) {
    return null;
  }
  const one = soldOut.length === 1;
  const rest = lines.length > 0;
  const shop = SHOP[soldOut[0].kind];
  return (
    <section role="status" className="sticker rounded-[14px] border-brand bg-surface p-4 sm:p-5 [--sh:5px]">
      <h2 className="text-[17px] font-bold leading-snug text-white">
        {one ? "1 item do carrinho esgotou" : `${soldOut.length} itens do carrinho esgotaram`}
      </h2>
      <p className="mt-1 text-sm text-[#c9c9d1]">
        {rest
          ? `${one ? "Ele não entra" : "Eles não entram"} no total nem no pedido.`
          : "Não sobrou nada para pagar agora."}
      </p>
      {/* G1378: com a lista abaixo de 14em (zoom ou letra grande), o nome vai para a 1ª linha com a
          largura toda, e a arte e o "Tirar" ficam lado a lado embaixo. A 100% a lista passa de 14em
          e fica como antes. */}
      <ul className="mt-3 divide-y-2 divide-outline @container">
        {soldOut.map((l) => (
          <li key={lineKey(l)} className="flex items-center gap-3 py-2.5 last:pb-0 @max-[14em]:flex-wrap @max-[14em]:gap-y-2">
            <div className="relative aspect-[5/7] w-10 shrink-0 overflow-hidden rounded-[5px] border-2 border-outline opacity-60">
              <ArtPlaceholder
                hue={l.kind === "single" ? "brand" : "royal"}
                angle="90"
                label=""
                imageURL={l.imageURL}
                alt=""
              />
            </div>
            <div className="min-w-0 flex-1 @max-[14em]:order-first @max-[14em]:basis-full">
              <div className="text-[15px] font-bold leading-tight text-white @max-[14em]:[overflow-wrap:anywhere]">{l.name}</div>
              <div className="truncate text-xs text-muted">{l.meta}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                trackRemoveFromCart(l);
                remove(l);
              }}
              aria-label={`Tirar ${l.name} do carrinho`}
              className="min-h-[44px] shrink-0 rounded px-2 text-sm font-semibold text-brand-soft underline underline-offset-4"
            >
              Tirar
            </button>
          </li>
        ))}
      </ul>
      {!rest && (
        <Link
          href={shop.href}
          className="arcade-press sticker mt-4 inline-flex min-h-[48px] items-center rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white [--sh:4px]"
        >
          {shop.label}
        </Link>
      )}
    </section>
  );
}
