"use client";

import { useEffect, useState } from "react";
import { useAccount } from "@/lib/account";
import { cofreBoxShows, cofreBoxText, cofreRules, type CofreLine, type CofreRules } from "@/lib/cofre";

// Lote 258 B2: no Resumo do carrinho, logo abaixo da barra do frete grátis, a caixa que
// lembra do cofre. Só para quem está logado: sem conta, o servidor não diz se o cofre está
// ligado (GET /cofre pede a conta), e o checkout também não mostra o cofre.
export default function CofreBox({ lines }: { lines: readonly CofreLine[] }) {
  const { status } = useAccount();
  const [rules, setRules] = useState<CofreRules | null>(null);

  useEffect(() => {
    if (status !== "ready") {
      setRules(null);
      return;
    }
    let live = true;
    fetch("/api/cofre", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => {
        if (live) setRules(cofreRules(d));
      })
      .catch(() => {
        if (live) setRules(null);
      });
    return () => {
      live = false;
    };
  }, [status]);

  if (!rules || !cofreBoxShows(rules, lines)) return null;
  const text = cofreBoxText(rules.keepDays);
  return (
    <div data-cofre-caixa className="mt-4 rounded-[8px] border-[3px] border-royal bg-outline px-3 py-2.5 text-sm text-[#c9c9d1]">
      <div className="font-pixel text-[11px] text-white">GUARDE NO SEU COFRE</div>
      <p className="mt-1.5">
        {text.lead}
        <strong className="text-white">{text.choice}</strong>
        {text.rest}
      </p>
    </div>
  );
}
