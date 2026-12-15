"use client";

import { EARLY_CARD_ASK, EARLY_CARD_LINK, EARLY_PIX } from "@/lib/inapp";

// G498: aviso do passo 1, só dentro do Instagram ou do Facebook. Quem quer pagar no
// cartão sai para o navegador antes de digitar o CEP e os dados; o Pix segue aqui.
// G546 (lote 170): o Pix vem primeiro. G655 (lote 202): Pix e cartão na mesma linha, para o
// preço da primeira entrega aparecer inteiro acima da barra do total.
// O aviso do passo 3 (InAppCardNotice) continua para quem escolher cartão lá.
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
        <p className="mt-1 text-sm text-[#c9c9d1]">
          Não abriu? Toque em <strong className="text-white">⋯</strong> no canto de cima da tela e escolha{" "}
          <strong className="text-white">“Abrir no navegador externo”</strong>. O carrinho vai junto.
        </p>
      )}
    </div>
  );
}
