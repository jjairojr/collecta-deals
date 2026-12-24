"use client";

import Link from "next/link";
import { trackWhatsAppContact } from "@/lib/analytics";
import { brl } from "@/lib/format";
import type { SoldOutNext } from "@/lib/sold-out-next";
import { restockURL } from "@/lib/whatsapp";

export default function SoldOutBox({
  name,
  price,
  path,
  notice,
  compact = false,
  buttonRef,
  next,
}: {
  name: string;
  price: number;
  path: string;
  notice?: React.ReactNode;
  /** No celular, sem moldura e com o botão logo depois do preço. A página da carta não liga. */
  compact?: boolean;
  /** Para a página saber se o botão está na tela. */
  buttonRef?: React.Ref<HTMLAnchorElement>;
  /**
   * Lote 247 (G746, G516): o próximo passo à venda, antes do WhatsApp. Sem ele, tudo igual.
   * Com "#", rola até a grade da própria página.
   */
  next?: SoldOutNext;
}) {
  const ask = next
    ? "mt-3 h-12 border-4 border-brand-soft text-brand-soft"
    : `sticker bg-brand text-white [--sh:6px] ${compact ? "max-lg:mt-3.5 max-lg:h-[52px] lg:mt-5 lg:py-3.5" : "mt-5 py-3.5"}`;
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
        <span className="text-[13px] text-muted">último preço na loja, no Pix</span>
      </div>
      <p className={`text-[14px] leading-relaxed text-muted ${compact ? "max-lg:order-1 max-lg:mt-3.5 lg:mt-3" : "mt-3"}`}>
        {next ? next.text : <>Acabou o nosso estoque. Pergunte no WhatsApp se vai chegar de novo.</>}
      </p>
      {notice}
      {next && (
        <Link
          href={next.href}
          className={`arcade-press sticker flex h-[52px] min-w-[220px] items-center justify-center rounded-[10px] bg-brand px-2 text-center font-pixel text-[11px] leading-snug text-white [--sh:6px] ${compact ? "max-lg:mt-3.5 lg:mt-5" : "mt-5"}`}
        >
          {next.label}
        </Link>
      )}
      <a
        ref={buttonRef}
        href={restockURL(name, path)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppContact("avise_me")}
        className={`arcade-press flex min-w-[220px] items-center justify-center rounded-[10px] px-2 text-center font-pixel text-[11px] ${ask}`}
      >
        PERGUNTAR NO WHATSAPP
      </a>
    </div>
  );
}
