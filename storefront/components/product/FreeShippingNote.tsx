import Link from "next/link";
import { boosterDealHeadline, FREE_OPTION, freeShippingProductSentence, pageShowsFreeShipping } from "@/lib/free-shipping";
import { HANDLING_LABEL } from "@/lib/store";

// The delivery box next to the price: when the buyer learns the deadline, and the free
// shipping rule from the server's limit (freeShippingMinBRL), so the page confirms what the
// ads and the checkout say. That sentence is hidden when there is no free shipping or
// the product alone is above the limit. A pre-order has its own date, so the
// posting time of the items in stock is left out. On the booster of the other rule
// (freeShippingSKU), `boosterQty` adds "Leve 3 boosters"; 0 means the page is not that booster.
export default function FreeShippingNote({
  minBRL,
  priceCents,
  preorder = false,
  boosterQty = 0,
}: {
  minBRL: number;
  priceCents: number;
  preorder?: boolean;
  boosterQty?: number;
}) {
  return (
    <div className="mt-3 rounded-[8px] border-[3px] border-royal bg-outline px-3 py-2 text-sm text-white">
      <p>
        <strong>Entrega:</strong> {preorder ? "o" : `postamos em até ${HANDLING_LABEL}. O`} prazo depende do seu CEP e
        aparece no checkout.{" "}
        <Link href="/frete" className="text-brand-soft underline underline-offset-4">
          Frete e prazos
        </Link>
        . Em Goiânia, retire na loja sem frete.
      </p>
      {boosterQty > 0 && (
        <p className="mt-1">
          <strong>{boosterDealHeadline(boosterQty)}</strong> {FREE_OPTION}. Vale com {boosterQty} deste booster no
          carrinho, avulsos ou em kit.
        </p>
      )}
      {pageShowsFreeShipping(minBRL, priceCents) && (
        <p className="mt-1">
          Tem {freeShippingProductSentence(minBRL)}. As outras opções de envio continuam pagas.
        </p>
      )}
    </div>
  );
}
