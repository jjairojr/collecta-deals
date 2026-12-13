"use client";

import { EARLY_CARD_TITLE, earlyCardText, type InApp } from "@/lib/inapp";

// G498: aviso do passo 1, só dentro do Instagram ou do Facebook. Quem quer pagar no
// cartão sai para o navegador antes de digitar o CEP e os dados; o Pix segue aqui.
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
    <div
      id="inapp-early-notice"
      role="note"
      data-testid="inapp-early-notice"
      className="mb-4 rounded-[12px] bg-royal px-4 py-3 text-white"
    >
      <p className="font-pixel text-[9px] text-brand-soft">{EARLY_CARD_TITLE}</p>
      <p className="mt-1.5 text-[14px] leading-snug">{earlyCardText(app)}</p>
      <button
        type="button"
        onClick={onOpenBrowser}
        className="inline-flex min-h-11 items-center font-pixel text-[10px] text-brand-soft underline underline-offset-4"
      >
        ABRIR NO NAVEGADOR
      </button>
      {tried && (
        <p className="text-sm text-[#c9c9d1]">
          Não abriu? Toque em <strong className="text-white">⋯</strong> no canto de cima da tela e escolha{" "}
          <strong className="text-white">“Abrir no navegador externo”</strong>. O carrinho vai junto.
        </p>
      )}
    </div>
  );
}
