"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import DeadEnd, { DEAD_END_BUTTON } from "@/components/ui/DeadEnd";
import SearchBox from "@/components/ui/SearchBox";
import { deadLinkFor } from "@/lib/dead-link";
import { searchPath } from "@/lib/search-path";
import { whatsappURL } from "@/lib/whatsapp";

export const DEAD_LINK_TEXT = {
  generic: "O link está errado ou o produto saiu do site. Busque de novo ou escolha por onde continuar.",
  product: "Esse produto saiu do site ou mudou de endereço. Veja os parecidos que temos agora.",
  collection: "Essa coleção não está mais no site. Veja as cartas que temos agora.",
} as const;

// G1181: o not-found não recebe params, então o endereço vem do usePathname.
// Produto: VER PARECIDOS e a busca já preenchida. Coleção: o botão do jogo no lugar de SELADOS e SINGLES.
export default function DeadLinkSearch() {
  const dead = deadLinkFor(usePathname());
  const text = dead ? DEAD_LINK_TEXT[dead.kind] : DEAD_LINK_TEXT.generic;

  return (
    <DeadEnd title="Página não encontrada" text={text}>
      {dead?.kind === "product" && (
        <Link href={searchPath(dead.term)} className={DEAD_END_BUTTON.main}>
          VER PARECIDOS
        </Link>
      )}
      <SearchBox initial={dead?.kind === "product" ? dead.term : undefined} />
      <nav aria-label="Continuar no site" className="grid w-full max-w-md grid-cols-2 gap-3 sm:flex sm:justify-center">
        {dead?.kind === "collection" ? (
          <Link href={dead.href} className={`${DEAD_END_BUTTON.main} max-sm:col-span-2`}>
            {dead.label}
          </Link>
        ) : (
          <>
            <Link href="/selado" className={DEAD_END_BUTTON.link}>
              SELADOS
            </Link>
            <Link href="/singles" className={DEAD_END_BUTTON.link}>
              SINGLES
            </Link>
          </>
        )}
        <Link href="/acessorios" className={`${DEAD_END_BUTTON.link} max-sm:col-span-2`}>
          ACESSORIOS
        </Link>
      </nav>
      <WhatsAppLink
        href={whatsappURL("Olá! Procurei um produto no site e não achei. Podem me ajudar?")}
        origin="pagina_nao_encontrada"
        className={DEAD_END_BUTTON.whatsapp}
      >
        CHAMAR NO WHATSAPP
      </WhatsAppLink>
    </DeadEnd>
  );
}
