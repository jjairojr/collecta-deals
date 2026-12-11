"use client";

import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import DeadEnd, { DEAD_END_BUTTON } from "@/components/ui/DeadEnd";
import { whatsappURL } from "@/lib/whatsapp";

// "Tentar de novo" e "Início" recarregam a página de propósito: a falha costuma
// ser do servidor, e só um pedido novo traz a página inteira de volta. O carrinho
// fica no navegador e volta junto.
export default function ErrorScreen() {
  return (
    <DeadEnd
      title="Esta página não abriu"
      text="Tivemos uma falha no site. Espere alguns segundos e tente de novo. Seu carrinho continua salvo neste aparelho."
    >
      <div className="grid w-full max-w-md grid-cols-1 gap-3 sm:flex sm:justify-center">
        <button type="button" onClick={() => window.location.reload()} className={DEAD_END_BUTTON.main}>
          TENTAR DE NOVO
        </button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={DEAD_END_BUTTON.link}>
          IR PARA O INICIO
        </a>
      </div>
      <WhatsAppLink
        href={whatsappURL("Olá! Uma página do site não abriu para mim. Podem me ajudar?")}
        origin="tela_de_erro"
        className={DEAD_END_BUTTON.whatsapp}
      >
        CHAMAR NO WHATSAPP
      </WhatsAppLink>
    </DeadEnd>
  );
}
