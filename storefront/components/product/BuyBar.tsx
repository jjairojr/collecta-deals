"use client";

import { useRef } from "react";
import { useBarraFixaMedida } from "@/lib/use-barra-fixa";

/**
 * Celular: o produto, o preço e o próximo passo à vista quando o botão da página não
 * está. Quem usa só a põe na página nessa hora, então fora dela nada recebe foco. A
 * classe barra-fixa (globals.css) abre o espaço no fim da página e sobe o aviso "NO
 * CARRINHO", como na barra do carrinho.
 * G1289: com letra grande (@max-[17em], a barra é @container), dois andares como a do carrinho:
 * título (até 2 linhas) e preço em cima, o botão na largura toda embaixo. A 100% nunca liga.
 */
export default function BuyBar({
  title,
  shipping,
  price,
  priceNote,
  children,
}: {
  title?: string;
  /** Pré-venda: quando sai (preorderBar). Inteiro, sem reticências. */
  shipping?: string;
  price: string;
  priceNote?: string;
  /** O botão (BUY_BAR_BUTTON). */
  children: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  useBarraFixaMedida(bar);
  return (
    <div ref={bar} className="barra-fixa fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand bg-outline px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden @container">
      <div className="flex items-center gap-3 @max-[17em]:flex-wrap">
        <div className="min-w-0 flex-1 @max-[17em]:order-first @max-[17em]:basis-full">
          {title && <div className="truncate text-[13px] text-[#c9c9d1] @max-[17em]:line-clamp-2 @max-[17em]:whitespace-normal">{title}</div>}
          {shipping && <div className="text-[13px] text-[#c9c9d1] max-[374px]:text-[12px]">{shipping}</div>}
          <div className="mt-0.5 whitespace-nowrap text-white @max-[17em]:whitespace-normal">
            <strong className="text-[18px] @max-[17em]:whitespace-nowrap">{price}</strong>
            {priceNote && <span className="text-[13px] text-[#c9c9d1]"> {priceNote}</span>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export const BUY_BAR_BUTTON =
  "flex min-h-[48px] shrink-0 items-center rounded-[10px] bg-brand px-4 font-pixel text-[10px] text-white @max-[17em]:flex-1 @max-[17em]:justify-center";
