"use client";

import ErrorScreen from "@/components/ui/ErrorScreen";

// Tela de erro que ocupa a página inteira, sem o topo e o menu de sempre: eles
// dependem do catálogo, que é justamente o que falhou.
export default function ErrorPage() {
  return (
    <>
      <div className="border-b-[6px] border-outline bg-brand px-5 py-4 text-center">
        <span className="font-display logo-shadow text-[34px] leading-none text-white">COLLECTA</span>
      </div>
      <main>
        <ErrorScreen />
      </main>
    </>
  );
}

export const ERROR_PAGE_TITLE = "Esta página não abriu — Collecta";
