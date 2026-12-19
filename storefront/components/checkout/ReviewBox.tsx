"use client";

import Link from "next/link";
import { trackWhatsAppContact } from "@/lib/analytics";
import { reviewLink } from "@/lib/avaliacoes";
import type { PublicOrder } from "@/lib/checkout";
import { openLateOrderWhatsApp } from "@/lib/whatsapp";

/**
 * Lote 257 (B2): o convite para avaliar, só quando o servidor manda o link (pedido
 * entregue, ou enviado há 7 dias). Depois de avaliar, só o obrigado, sem botão.
 *
 * Lote 257 C (G813): no enviado, a loja não sabe se o pacote chegou. O texto pergunta
 * "Já recebeu?" e quem ainda espera fala deste pedido no WhatsApp, por botão (o número
 * não vai em nenhum href). O entregue continua igual.
 */
export default function ReviewBox({ order }: { order: PublicOrder }) {
  if (order.reviewed) {
    return <p className="mt-4 text-sm font-bold text-white">Obrigado pela avaliação.</p>;
  }
  const path = order.reviewPath;
  if (!path || !/^\/avaliar\/[a-f0-9]{32}$/.test(path)) {
    return null;
  }
  const shipped = order.status === "shipped";
  return (
    <div className="sticker mt-4 rounded-[10px] bg-surface p-4 [--sh:3px] sm:max-w-[360px]">
      <p className="text-[15px] leading-snug text-white">
        <strong>{shipped ? "Já recebeu? Conte como foi." : "Seu pedido chegou? Conte como foi."}</strong> Leva menos de 1 minuto.
      </p>
      <Link
        href={reviewLink(path, order.id)}
        className="arcade-press sticker mt-3 flex min-h-12 w-full items-center justify-center rounded-[10px] bg-brand px-3 font-pixel text-[9px] text-white [--sh:3px]"
      >
        AVALIAR MEU PEDIDO
      </Link>
      {shipped && (
        <button
          type="button"
          onClick={() => {
            trackWhatsAppContact("pedido_nao_chegou");
            openLateOrderWhatsApp(order.number);
          }}
          className="mt-2 flex min-h-11 w-full items-center justify-center text-center text-sm font-bold text-white underline underline-offset-4"
        >
          Ainda não chegou? Falar deste pedido no WhatsApp
        </button>
      )}
    </div>
  );
}
