"use client";

import Link from "next/link";
import { ChristmasPickupNote, useBeforeChristmas } from "@/components/chrome/ChristmasClosedNote";
import { CHRISTMAS_MAIL_NOTE } from "@/lib/christmas";
import { boosterDealHeadline, FREE_OPTION, freeShippingRule } from "@/lib/free-shipping";
import { HANDLING_LABEL } from "@/lib/store";
import StoreHoursInline from "@/components/chrome/StoreHoursInline";

// The delivery box next to the price: when the buyer learns the deadline, and the free
// shipping rule from the server's minimum (freeShippingMinBRL), so the page confirms what the
// ads and the checkout say. That sentence is hidden when there is no free shipping; there is
// no ceiling since lote 163. A pre-order has its own date, so the
// posting time of the items in stock is left out. On the booster of the other rule
// (freeShippingSKU), `boosterQty` adds "Leve N boosters"; 0 means the page is not that booster.
export default function FreeShippingNote({
  minBRL,
  preorder = false,
  boosterQty = 0,
  christmasClosed = false,
  christmasMail = false,
}: {
  minBRL: number;
  preorder?: boolean;
  boosterQty?: number;
  /** G835: a conta do servidor para o aviso da retirada no Natal (showChristmasClosed). */
  christmasClosed?: boolean;
  /** G869: a conta do servidor para o aviso do correio até a véspera do Natal (beforeChristmas). */
  christmasMail?: boolean;
}) {
  const mail = useBeforeChristmas(christmasMail);
  const handling = preorder ? "o" : `postamos em até ${HANDLING_LABEL}. O`;
  return (
    <div className="mt-3 rounded-[8px] border-[3px] border-royal bg-outline px-3 py-2 text-sm text-white">
      <p>
        <strong>Entrega:</strong>{" "}
        {mail ? `${CHRISTMAS_MAIL_NOTE} ${handling.charAt(0).toUpperCase()}${handling.slice(1)}` : handling} prazo depende do seu CEP e
        aparece no checkout.{" "}
        <Link href="/frete" className="text-brand-soft underline underline-offset-4">
          Frete e prazos
        </Link>
        . Em Goiânia, retire na loja sem frete: <StoreHoursInline />.
        <ChristmasPickupNote initial={christmasClosed} />
      </p>
      {boosterQty > 0 && (
        <p className="mt-1">
          <strong>{boosterDealHeadline(boosterQty)}</strong> {FREE_OPTION}. Vale com {boosterQty} deste booster no
          carrinho, avulsos ou em kit.
        </p>
      )}
      {minBRL > 0 && (
        <p className="mt-1">
          {freeShippingRule(minBRL)} As outras opções de envio continuam pagas.
        </p>
      )}
    </div>
  );
}
