import Link from "next/link";
import type { Metadata } from "next";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import DeadEnd, { DEAD_END_BUTTON } from "@/components/ui/DeadEnd";
import SearchBox from "@/components/ui/SearchBox";
import { whatsappURL } from "@/lib/whatsapp";

// O Next já põe o noindex e o status 404; aqui vai só o que a pessoa lê.
export const metadata: Metadata = {
  title: "Página não encontrada",
  description: "Este endereço não existe ou saiu do site da Collecta.",
};

export default function NotFound() {
  return (
    <DeadEnd
      title="Página não encontrada"
      text="O link está errado ou o produto saiu do site. Busque de novo ou escolha por onde continuar."
    >
      <SearchBox />
      <nav aria-label="Continuar no site" className="grid w-full max-w-md grid-cols-2 gap-3 sm:flex sm:justify-center">
        <Link href="/selado" className={DEAD_END_BUTTON.link}>
          SELADOS
        </Link>
        <Link href="/singles" className={DEAD_END_BUTTON.link}>
          SINGLES
        </Link>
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
