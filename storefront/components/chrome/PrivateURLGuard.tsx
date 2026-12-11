"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { gaPagePatch } from "@/lib/private-url";

declare global {
  interface Window {
    __collectaGaPatched?: boolean;
  }
}

// Rede de segurança do lib/private-url.ts. As páginas /pedido/<código> e
// /complemento/<código> abrem e fecham carregando a página inteira; se alguma
// troca sem recarregar escapar, o GA não fica com o endereço velho para os
// próximos eventos: entrando, recebe o endereço limpo; saindo, o de verdade.
export default function PrivateURLGuard() {
  const pathname = usePathname();
  const previous = useRef<string | null>(null);

  // Antes dos efeitos da página nova: o primeiro evento dela já sai com o endereço certo.
  useLayoutEffect(() => {
    const href = window.location.href;
    const before = previous.current;
    previous.current = href;
    if (before === null || typeof window.gtag !== "function") {
      return;
    }
    const patch = gaPagePatch(href, before, window.location.origin, window.__collectaGaPatched === true);
    if (patch) {
      window.__collectaGaPatched = true;
      window.gtag("set", patch);
    }
  }, [pathname]);

  return null;
}
