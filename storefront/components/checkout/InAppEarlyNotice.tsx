"use client";

import {
  EARLY_CARD_ASK,
  EARLY_CARD_LINK,
  EARLY_PIX_LEAD,
  EARLY_PIX_TEXT,
  earlyCardAfter,
  type InApp,
} from "@/lib/inapp";

// G498: aviso do passo 1, só dentro do Instagram ou do Facebook. Quem quer pagar no
// cartão sai para o navegador antes de digitar o CEP e os dados; o Pix segue aqui.
// G546 (lote 170): o Pix vem primeiro; o cartão é uma linha menor, abaixo, com o link.
// O aviso do passo 3 (InAppCardNotice) continua para quem escolher cartão lá.
export default function InAppEarlyNotice({
  app,
  tried,
  onOpenBrowser,
}: {
  app: InApp;
  /** Já tocou em abrir e a página continuou aqui: mostra o caminho pelo ⋯. */
  tried: boolean;
  onOpenBrowser: () => void;
}) {
  return (
    <div id="inapp-early-notice" role="note" data-testid="inapp-early-notice" className="mb-4">
      <p data-testid="inapp-pix-first" className="rounded-[12px] bg-royal px-4 py-2.5 text-[14px] leading-snug text-white">
        <strong>{EARLY_PIX_LEAD}</strong> {EARLY_PIX_TEXT}
      </p>
      <p data-testid="inapp-card-line" className="mt-1 text-[13px] leading-snug text-muted">
        {EARLY_CARD_ASK}{" "}
        <button
          type="button"
          onClick={onOpenBrowser}
          className="-my-[13px] inline-block py-[13px] text-brand-soft underline underline-offset-4"
        >
          {EARLY_CARD_LINK}
        </button>
        {earlyCardAfter(app)}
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
