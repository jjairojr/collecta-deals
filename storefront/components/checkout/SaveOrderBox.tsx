"use client";

import Link from "next/link";
import CopyButton from "@/components/account/CopyButton";
import { useAccount } from "@/lib/account";
import { trackSaveOrderLink } from "@/lib/analytics";
import { openSaveOrderWhatsApp } from "@/lib/whatsapp";

/**
 * O link do pedido é o único caminho de volta de quem compra sem conta: a loja não o manda
 * por canal nenhum (G468). Nada fica guardado no aparelho, e nada sai sem a pessoa tocar
 * em enviar no WhatsApp dela.
 */
export default function SaveOrderBox({ number }: { number: number }) {
  const { status } = useAccount();
  // Sem a query: a volta do Mercado Pago traz o pagamento no endereço.
  const link = window.location.origin + window.location.pathname;
  return (
    <section
      aria-labelledby="guarde-pedido"
      className="sticker mt-4 rounded-[10px] border-2 border-outline bg-surface p-4 text-white [--sh:3px] sm:max-w-[360px]"
    >
      <h2 id="guarde-pedido" className="text-[12px] leading-4 font-bold">
        Guarde este pedido
      </h2>
      <p className="mt-1 text-sm leading-5 text-[#c9c9d1]">
        {status === "ready" ? (
          <>
            Pedido feito com a conta aberta também fica em{" "}
            <Link href="/conta/pedidos" className="font-bold text-white underline underline-offset-4">
              Meus pedidos
            </Link>
            .
          </>
        ) : (
          "Sem conta, este link é o jeito de ver o pedido e o rastreio depois. Salve agora."
        )}
      </p>
      <CopyButton
        text={link}
        label="COPIAR LINK DO PEDIDO"
        onCopied={() => trackSaveOrderLink("copy_link")}
        className="mt-3 block h-11 w-full rounded-[10px] bg-white px-3 [--sh:3px]"
      />
      <button
        type="button"
        onClick={() => {
          trackSaveOrderLink("whatsapp");
          openSaveOrderWhatsApp(number, link);
        }}
        className="mt-3 min-h-11 w-full cursor-pointer rounded-[10px] bg-outline px-3 font-pixel text-[9px] text-white"
      >
        SALVAR NO MEU WHATSAPP
      </button>
    </section>
  );
}
