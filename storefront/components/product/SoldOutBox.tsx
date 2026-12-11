"use client";

import { trackWhatsAppContact } from "@/lib/analytics";
import { brl } from "@/lib/format";
import { absoluteURL } from "@/lib/site";
import { whatsappURL } from "@/lib/whatsapp";

export default function SoldOutBox({
  name,
  price,
  path,
  notice,
  compact = false,
}: {
  name: string;
  price: number;
  path: string;
  notice?: React.ReactNode;
  /** No celular, sem moldura e com o botão logo depois do preço. A página da carta não liga. */
  compact?: boolean;
}) {
  const href = whatsappURL(
    `Olá! Quero ser avisado quando ${name} voltar ao estoque: ${absoluteURL(path)}`,
  );
  return (
    <div
      className={`sticker rounded-[14px] ${
        compact
          ? "max-lg:mt-3 max-lg:flex max-lg:flex-col max-lg:border-0! max-lg:shadow-none! lg:mt-6 lg:bg-surface lg:p-6"
          : "mt-6 bg-surface p-6"
      }`}
      style={{ ["--sh" as string]: "6px" }}
    >
      <span className={`bg-outline px-2.5 py-1.5 font-pixel text-[9px] text-brand-soft ${compact ? "max-lg:hidden" : ""}`}>
        ESGOTADO
      </span>
      <div className={`flex flex-wrap items-baseline gap-3 ${compact ? "lg:mt-4" : "mt-4"}`}>
        <span className="font-pixel text-[18px] text-faint line-through sm:text-[24px]">
          {brl(price)}
        </span>
        <span className="text-[13px] text-muted">último preço na loja</span>
      </div>
      <p className={`text-[14px] leading-relaxed text-muted ${compact ? "max-lg:order-1 max-lg:mt-3.5 lg:mt-3" : "mt-3"}`}>
        Acabou o nosso estoque. Chama no WhatsApp que a gente avisa assim que chegar de novo, ou procura outra
        versão logo abaixo.
      </p>
      {notice}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppContact("avise_me")}
        className={`arcade-press sticker flex min-w-[220px] items-center justify-center rounded-[10px] bg-brand px-6 font-pixel text-[11px] text-white [--sh:6px] ${
          compact ? "max-lg:mt-3.5 max-lg:h-[52px] lg:mt-5 lg:py-3.5" : "mt-5 py-3.5"
        }`}
      >
        AVISE-ME NO WHATSAPP
      </a>
    </div>
  );
}
