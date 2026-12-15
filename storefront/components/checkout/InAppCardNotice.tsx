"use client";

import { useEffect, useRef } from "react";
import { trackInAppCardNotice } from "@/lib/analytics";
import { COPY_LINK, IN_APP_NAME, LINK_COPIED, MENU_CARRIES, stepCardText, type InApp } from "@/lib/inapp";

// Aviso para quem escolheu cartão dentro do Instagram ou do Facebook. Ali o
// cartão não cria pedido: o pagamento abre no navegador do celular. Pelo botão vão o
// carrinho, a entrega e os dados; pelo ⋯ e pelo link, só o carrinho. O Pix continua
// pago aqui mesmo.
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

  // No iPhone, uma caixa entre os dois botões, antes e depois de tocar (lote 205). No
  // Android, a linha do fim, só depois de tocar e não sair.
  const menuPath = (dots: string) => (
    <>
      {tried ? "Não abriu? Toque em " : "Se o botão não abrir, toque em "}
      <strong className={dots}>⋯</strong> no canto de cima da tela e escolha{" "}
      <strong className="text-white">“Abrir no navegador externo”</strong>. {MENU_CARRIES}
    </>
  );

  return (
    <div
      id="inapp-card-notice"
      role="note"
      data-testid="inapp-card-notice"
      className="sticker mt-4 rounded-[12px] bg-royal px-4 py-4 text-[15px] leading-snug text-white [--sh:3px]"
    >
      <p className="font-pixel text-[9px] text-brand-soft">VOCÊ ESTÁ NO NAVEGADOR DO {name.toUpperCase()}</p>
      <p className="mt-2">{stepCardText(app)}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          data-cartao-fora
          onClick={onOpenBrowser}
          className="arcade-press sticker min-h-[44px] rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
          PAGAR COM CARTÃO: ABRIR NO NAVEGADOR
        </button>
        {ios && (
          <p
            data-caixa-menu
            className="my-1 rounded-[10px] border-2 border-white px-3 py-2 text-sm text-white sm:order-last sm:col-span-2"
          >
            {menuPath("rounded-[6px] bg-white/20 px-[7px]")}
          </p>
        )}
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
      {(ios || tried) && (
        <div className="mt-3 text-sm text-[#c9c9d1]">
          {!ios && <p>{menuPath("text-white")}</p>}
          <button
            type="button"
            onClick={onCopy}
            className={`${ios ? "" : "mt-2 "}text-left text-brand-soft underline underline-offset-4`}
          >
            {copied ? LINK_COPIED : COPY_LINK}
          </button>
        </div>
      )}
    </div>
  );
}
