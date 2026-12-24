/**
 * Celular: o produto, o preço e o próximo passo à vista quando o botão da página não
 * está. Quem usa só a põe na página nessa hora, então fora dela nada recebe foco. A
 * classe barra-fixa (globals.css) abre o espaço no fim da página e sobe o aviso "NO
 * CARRINHO", como na barra do carrinho.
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
  return (
    <div className="barra-fixa fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t-4 border-brand bg-outline px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden">
      <div className="min-w-0 flex-1">
        {title && <div className="truncate text-[13px] text-[#c9c9d1]">{title}</div>}
        {shipping && <div className="text-[13px] text-[#c9c9d1] max-[374px]:text-[12px]">{shipping}</div>}
        <div className="mt-0.5 whitespace-nowrap text-white">
          <strong className="text-[18px]">{price}</strong>
          {/* G980: abaixo de 375 px o "no Pix" sai da tela, para o preço não passar por baixo do
              botão (a 320 px, R$ 1.234,56 no Pix não cabe ao lado de VER CARRINHO). O leitor de tela
              segue lendo. O preço não muda. */}
          {priceNote && <span className="text-[13px] text-[#c9c9d1] max-[375px]:sr-only"> {priceNote}</span>}
        </div>
      </div>
      {children}
    </div>
  );
}

export const BUY_BAR_BUTTON =
  "flex min-h-[48px] shrink-0 items-center rounded-[10px] bg-brand px-4 font-pixel text-[10px] text-white";
