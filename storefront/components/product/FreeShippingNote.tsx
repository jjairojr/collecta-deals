import Link from "next/link";
import { freeShippingProductSentence, pageShowsFreeShipping } from "@/lib/free-shipping";
import { HANDLING_LABEL } from "@/lib/store";

// The delivery box next to the price: when the buyer learns the deadline, and the free
// PAC rule from the server's limit (freeShippingMinBRL), so the page confirms what the
// ads and the checkout say. The PAC sentence is hidden when there is no free shipping or
// the product alone is above the PAC value limit. A pre-order has its own date, so the
// posting time of the items in stock is left out.
export default function FreeShippingNote({
  minBRL,
  priceCents,
  preorder = false,
}: {
  minBRL: number;
  priceCents: number;
  preorder?: boolean;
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
      {pageShowsFreeShipping(minBRL, priceCents) && (
        <p className="mt-1">
          Tem {freeShippingProductSentence(minBRL)}. As outras opções de envio continuam pagas.
        </p>
      )}
    </div>
  );
}
