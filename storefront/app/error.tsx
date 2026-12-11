"use client";

import { ERROR_PAGE_TITLE } from "@/components/ui/ErrorPage";
import ErrorScreen from "@/components/ui/ErrorScreen";

// Falha dentro de uma página: o topo, o menu e o rodapé continuam na tela. O título
// vem daqui porque a página que falhou não chegou a mandar o dela.
export default function PageError() {
  return (
    <>
      <title>{ERROR_PAGE_TITLE}</title>
      <ErrorScreen />
    </>
  );
}
