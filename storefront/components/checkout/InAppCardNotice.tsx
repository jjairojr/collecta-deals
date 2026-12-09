"use client";

import { useEffect, useRef } from "react";
import { trackInAppCardNotice } from "@/lib/analytics";
import { IN_APP_NAME, type InApp } from "@/lib/inapp";

// Aviso para quem escolheu cartão dentro do Instagram ou do Facebook. Ali o
// cartão não cria pedido: o pagamento abre no navegador do celular, com o
// carrinho junto. O Pix continua pago aqui mesmo.
export default function InAppCardNotice({
  app,
  ios,
  tried,
  copied,
  onOpenBrowser,
  onCopy,
  onChoosePix,
}: {
  app: InApp;
  /** No iPhone, o menu ⋯ é o caminho certo; o atalho do Safari nem sempre sai do app. */
  ios: boolean;
  /** Já tocou em abrir e a página continuou aqui. */
  tried: boolean;
  copied: boolean;
  onOpenBrowser: () => void;
  onCopy: () => void;
  onChoosePix: () => void;
}) {
  const seen = useRef(false);
  const name = IN_APP_NAME[app];

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      trackInAppCardNotice("view", app);
    }
  }, [app]);

  const showManual = ios || tried;

  return (
    <div
      id="inapp-card-notice"
      role="note"
      data-testid="inapp-card-notice"
      className="sticker mt-4 rounded-[12px] bg-royal px-4 py-4 text-[15px] leading-snug text-white [--sh:3px]"
    >
      <p className="font-pixel text-[9px] text-brand-soft">VOCÊ ESTÁ NO NAVEGADOR DO {name.toUpperCase()}</p>
      <p className="mt-2">
        Aqui dentro do {name}, o pagamento com cartão não funciona. Para pagar no cartão, abra a loja no navegador do
        celular: seu carrinho vai junto. Ou pague no Pix aqui mesmo, com aprovação na hora.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={onOpenBrowser}
          className="arcade-press sticker min-h-[44px] rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
          PAGAR COM CARTÃO: ABRIR NO NAVEGADOR
        </button>
        <button
          type="button"
          onClick={() => {
            trackInAppCardNotice("choose_pix", app);
            onChoosePix();
          }}
          className="arcade-press sticker min-h-[44px] rounded-[10px] bg-outline px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
          PAGAR NO PIX AQUI
        </button>
      </div>
      {showManual && (
        <div className="mt-3 text-sm text-[#c9c9d1]">
          <p>
            {tried ? "Não abriu? " : ""}Toque em <strong className="text-white">⋯</strong> no canto de cima da tela e
            escolha <strong className="text-white">“Abrir no navegador externo”</strong>. O carrinho vai junto.
          </p>
          <button type="button" onClick={onCopy} className="mt-2 text-brand-soft underline underline-offset-4">
            {copied ? "Link copiado: cole no Safari ou no Chrome." : "Ou copie o link do carrinho"}
          </button>
        </div>
      )}
    </div>
  );
}
