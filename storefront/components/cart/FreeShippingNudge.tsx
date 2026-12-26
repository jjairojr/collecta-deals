"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type Ref } from "react";
import { trackFreeShippingBarView, trackFreeShippingUnlocked } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { FREE_OPTION } from "@/lib/free-shipping";
import { crossedFreeShipping, missingBRL, type BarPlace, type NudgeBar } from "@/lib/free-shipping-nudge";

// Lote 256: a barra do frete grátis do aviso de adicionado e do resumo do checkout, e os
// eventos da barra. A conta é a do carrinho (nudgeBar parte de cartBarFreeShipping).

// Uma vez por tela: cada lugar conta uma vez enquanto o endereço da página não muda. Voltar
// ao carrinho depois de outra página é outra tela.
let viewedPath = "";
const viewed = new Set<string>();

/** Manda `free_shipping_bar_view` uma vez por tela quando há barra. Não desenha nada. */
export function BarViewEvent({ place, bar }: { place: BarPlace; bar: NudgeBar | null }) {
  const path = usePathname();
  const shown = bar !== null;
  const missing = bar ? missingBRL(bar) : 0;
  // Só a primeira barra da tela conta: o que falta muda a cada toque, a tela não.
  const first = useRef(missing);
  first.current = missing;
  useEffect(() => {
    if (path !== viewedPath) {
      viewedPath = path;
      viewed.clear();
    }
    if (!shown || viewed.has(place)) {
      return;
    }
    viewed.add(place);
    trackFreeShippingBarView(place, first.current);
  }, [place, path, shown]);
  return null;
}

const UNLOCKED_KEY = "collecta.frete-liberado";

function placeOf(path: string): BarPlace {
  if (path === "/carrinho") {
    return "cart";
  }
  return path === "/checkout" ? "checkout" : "toast";
}

/**
 * `free_shipping_unlocked`, uma vez por sessão, quando um toque leva o total no Pix ao
 * mínimo (no aviso de adicionado, no + do carrinho, na faixa "Complete com"). A entrada do
 * carrinho guardado ao abrir a página não conta (crossedFreeShipping).
 */
export function useFreeShippingUnlocked(minBRL: number): void {
  const { total, lastAdded } = useCart();
  const path = usePathname();
  const before = useRef(total);
  const nonce = useRef(lastAdded?.nonce ?? 0);
  useEffect(() => {
    const touched = (lastAdded?.nonce ?? 0) !== nonce.current;
    nonce.current = lastAdded?.nonce ?? 0;
    const from = before.current;
    before.current = total;
    if (!crossedFreeShipping(minBRL, from, total, touched)) {
      return;
    }
    try {
      if (window.sessionStorage.getItem(UNLOCKED_KEY) === "1") {
        return;
      }
      window.sessionStorage.setItem(UNLOCKED_KEY, "1");
    } catch {
      // Sem sessionStorage (Safari privado antigo): manda assim mesmo, no máximo uma vez por página.
    }
    trackFreeShippingUnlocked(placeOf(path), total);
  }, [minBRL, total, lastAdded, path]);
}

/**
 * A barra: o que falta (ou "liberado") e o progresso. `pix` acrescenta "no Pix" ao que falta
 * (checkout, onde o cartão tem outro preço). G1107: `paid` (frete pago escolhido) troca o
 * "liberado ✓" por uma frase sem ✓; a barra cheia fica.
 */
export function FreeShippingNudgeBar({
  bar,
  pix = false,
  className = "",
  track = "bg-surface",
  phraseRef,
  paid = false,
}: {
  bar: NudgeBar;
  pix?: boolean;
  /** G1107: há frete escolhido e ele é pago. Só a caixa do Resumo do checkout passa. */
  paid?: boolean;
  className?: string;
  /** G789: o checkout olha esta frase para a barra fixa não repetir o "liberado". */
  phraseRef?: Ref<HTMLParagraphElement>;
  /** A cor do trilho: a do fundo do aviso (bg-outline) não serve numa caixa bg-outline. */
  track?: string;
}) {
  const pct = bar.kind === "free" ? 100 : bar.pct;
  return (
    <div data-barra-frete className={className}>
      <p ref={phraseRef} className="text-[13px] leading-snug text-white">
        {bar.kind === "free" && paid ? (
          <>Frete grátis {FREE_OPTION}. Você escolheu um frete pago.</>
        ) : bar.kind === "free" ? (
          <>
            Frete grátis liberado {FREE_OPTION} <span className="text-brand-soft">✓</span>
          </>
        ) : (
          <>
            Faltam <span className="whitespace-nowrap font-bold text-brand">{bar.amount}</span>
            {pix ? " no Pix" : ""} para o frete grátis.
          </>
        )}
      </p>
      <div
        className={`mt-2 h-2 overflow-hidden rounded-full ${track}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Progresso para o frete grátis"
      >
        <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
