"use client";

import { useEffect, useRef, useState } from "react";
import { trackInAppCardNotice } from "@/lib/analytics";
import { encodeCart, externalURL, IN_APP_NAME, type CartRef, type InApp } from "@/lib/inapp";

// Aviso curto para quem escolheu cartão dentro do Instagram ou do Facebook. Só
// oferece: a forma de pagamento muda apenas se a pessoa tocar em "PAGAR NO PIX".
export default function InAppCardNotice({
  app,
  lines,
  onChoosePix,
}: {
  app: InApp;
  lines: CartRef[];
  onChoosePix: () => void;
}) {
  const [fallback, setFallback] = useState(false);
  const [copied, setCopied] = useState(false);
  const seen = useRef(false);
  const name = IN_APP_NAME[app];

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      trackInAppCardNotice("view", app);
    }
  }, [app]);

  const link = () => `${window.location.origin}/carrinho/levar?l=${encodeCart(lines)}`;

  const openBrowser = () => {
    trackInAppCardNotice("open_browser", app);
    window.location.href = externalURL(link(), navigator.userAgent);
    // Se o app não deixar sair, a página continua aqui: mostra o caminho manual.
    window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        setFallback(true);
      }
    }, 1500);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="note"
      className="sticker mt-4 rounded-[12px] bg-royal px-4 py-4 text-[15px] leading-snug text-white [--sh:3px]"
    >
      <p className="font-pixel text-[9px] text-brand-soft">VOCÊ ESTÁ NO NAVEGADOR DO {name.toUpperCase()}</p>
      <p className="mt-2">
        O pagamento com cartão pode funcionar melhor no navegador do celular. Você também pode pagar no Pix, com
        aprovação na hora.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={openBrowser}
          className="arcade-press sticker min-h-[44px] rounded-[10px] bg-brand px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
          ABRIR NO NAVEGADOR
        </button>
        <button
          type="button"
          onClick={() => {
            trackInAppCardNotice("choose_pix", app);
            onChoosePix();
          }}
          className="arcade-press sticker min-h-[44px] rounded-[10px] bg-outline px-4 py-2 font-pixel text-[10px] text-white [--sh:3px]"
        >
          PAGAR NO PIX
        </button>
      </div>
      <p className="mt-3 text-sm text-[#c9c9d1]">
        Seu carrinho vai junto. Se o navegador não abrir, toque em ⋯ no canto da tela e escolha “Abrir no navegador”.
      </p>
      {fallback && (
        <button
          type="button"
          onClick={() => void copy()}
          className="mt-2 text-sm text-brand-soft underline underline-offset-4"
        >
          {copied ? "Link copiado: cole no navegador do celular." : "Não abriu? Copiar o link do carrinho"}
        </button>
      )}
    </div>
  );
}
