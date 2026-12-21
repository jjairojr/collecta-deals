"use client";

import { EARLY_CARD_ASK, EARLY_CARD_LINK, EARLY_PIX } from "@/lib/inapp";

// G498: aviso só dentro do Instagram ou do Facebook; o Pix segue aqui, o cartão sai para o
// navegador. G546 (lote 170): o Pix vem primeiro. G655 (lote 202): Pix e cartão na mesma linha.
// G874 (b): saiu do passo 1 e fica só no passo 3 (Pagamento), acima das formas de pagamento,
// enquanto o cartão não está marcado. Lá, o toque leva também a entrega e os dados (rascunho).
// Com o cartão marcado, fica o aviso do cartão (InAppCardNotice).
export default function InAppEarlyNotice({
  tried,
  onOpenBrowser,
}: {
  /** Já tocou em abrir e a página continuou aqui: mostra o caminho pelo ⋯. */
  tried: boolean;
  onOpenBrowser: () => void;
}) {
  return (
    <div id="inapp-early-notice" role="note" data-testid="inapp-early-notice" className="mb-4">
      <p data-testid="inapp-early-line" className="text-[13px] leading-snug text-[#c9c9d1]">
        <strong className="text-white">{EARLY_PIX}</strong> {EARLY_CARD_ASK}{" "}
        <button
          type="button"
          onClick={onOpenBrowser}
          className="-my-[13px] inline-block py-[13px] text-brand-soft underline underline-offset-4"
        >
          {EARLY_CARD_LINK}
        </button>
        .
      </p>
      {tried && (
        // Lote 289 (G887, D8): a rolagem do "Não abriu?" para acima da barra.
        <p id="inapp-early-manual" className="scroll-mb-[calc(var(--barra-fixa,0px)+12px)] mt-1 text-sm text-[#c9c9d1]">
          Não abriu? Toque em <strong className="text-white">⋯</strong> no canto de cima da tela e escolha{" "}
          <strong className="text-white">“Abrir no navegador externo”</strong>. O carrinho vai junto.
        </p>
      )}
    </div>
  );
}
