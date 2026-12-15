"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEventHandler } from "react";
import type { ToastSpot } from "@/lib/cart";
import { besideButtons, overPhotos, underMenu, type Band } from "@/lib/toast-place";

/** Até 639 px. Dali para cima o aviso da lista de cartas fica no canto da tela. */
const PHONE = 640;
/** A folga do aviso no pé da tela (`1rem` em `footClassName`). */
const FOOT = 16;
/** Enquanto o aviso chega, o toque passa para o que está embaixo dele. */
const PASS_MS = 500;

const bandOf = (el: Element | null | undefined): Band | undefined => {
  const box = el?.getBoundingClientRect();
  return box && { top: box.top, bottom: box.bottom };
};

/** O lugar do aviso na tela, ou nulo para o pé dela. */
function placeOf(spot: ToastSpot, height: number): number | null {
  // `innerHeight`, e não `visualViewport`: no toque que fecha o teclado, este ainda dá a tela menor.
  const menu = [...document.querySelectorAll(".topo-fixo, .topo-fixo ~ nav")].map((el) => el.getBoundingClientRect().bottom);
  const screen = { top: Math.max(0, ...menu), bottom: window.innerHeight };
  if (spot.where === "top") {
    const first = bandOf(spot.first);
    const button = bandOf(spot.button);
    const last = bandOf(spot.last);
    // O pé da tela sobe com a barra fixa, que também é o espaço no fim da página (globals.css).
    const foot = screen.bottom - FOOT - (parseFloat(getComputedStyle(document.body).paddingBottom) || 0);
    return first && button && last ? underMenu({ screen, height, first, button, last, foot }) : null;
  }
  if (window.innerWidth >= PHONE) {
    return null;
  }
  if (spot.where === "buttons") {
    const first = bandOf(spot.first);
    const last = bandOf(spot.last);
    return first && last ? besideButtons({ screen, height, first, last }) : null;
  }
  const button = bandOf(spot.button);
  const card = spot.button?.closest("a");
  const photo = bandOf(card?.querySelector("[data-foto]"));
  if (!button || !card || !photo) {
    return null;
  }
  const end = card.getBoundingClientRect().bottom;
  const nextCard = [...(card.parentElement?.children ?? [])].find((el) => el.getBoundingClientRect().top >= end);
  const nextPhoto = bandOf(nextCard?.querySelector("[data-foto]"));
  return overPhotos({ screen, height, button, photo, nextPhoto });
}

// A caixa do aviso do carrinho (lote 55, G168). Com o lugar do toque (`spot`), no celular ela
// vai para perto do botão sem cobrir outro, e rola com a página. Na página de produto, ela vai
// para o alto, também no computador (G703), e ganha a borda rosa: ali é preto sobre preto.
// Sem ele, fica no pé da tela, como sempre.
export default function ToastBox({
  spot,
  onClose,
  footClassName,
  onPointerEnter,
  onPointerLeave,
  children,
}: {
  spot?: ToastSpot;
  onClose: () => void;
  footClassName: string;
  onPointerEnter: PointerEventHandler;
  onPointerLeave: PointerEventHandler;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** `top` na página. `height` fica guardada até o aviso fechar: depois do + ADD ele encolhe,
      e o segundo toque cairia na carta de trás. */
  const [at, setAt] = useState<{ top: number | null; height: number } | null>(null);
  const [passing, setPassing] = useState(false);

  // Antes do desenho: o aviso já nasce no lugar.
  useLayoutEffect(() => {
    const place = () => {
      const height = (box.current?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      const y = spot ? placeOf(spot, height) : null;
      setAt(y !== null || (spot && window.innerWidth < PHONE) ? { top: y === null ? null : y + window.scrollY, height } : null);
    };
    place();
    // Só a largura muda as cartas de lugar. A altura muda sozinha no iPhone, quando a barra do
    // Safari encolhe ao rolar, e o aviso pularia.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        place();
      }
    };
    window.addEventListener("resize", onResize);
    setPassing(spot !== undefined && window.innerWidth < PHONE);
    const t = setTimeout(() => setPassing(false), PASS_MS);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(t);
    };
  }, [spot]);

  // Trocou de página, de ordem ou de filtro: o que estava embaixo do aviso é outra coisa.
  const url = `${usePathname()}?${useSearchParams()}`;
  const opened = useRef({ spot, url });
  useEffect(() => {
    if (opened.current.spot !== spot) {
      opened.current = { spot, url };
    } else if (at && opened.current.url !== url) {
      onClose();
    }
  }, [spot, url, at, onClose]);

  const onPage = at !== null && at.top !== null;
  return (
    <div
      ref={box}
      // Na página ele passa por baixo do cabeçalho preso.
      className={`inset-x-4 sm:inset-x-auto sm:right-6 sm:w-[360px] ${onPage ? "absolute z-30" : `fixed z-50 ${footClassName}`} ${
        passing ? "pointer-events-none" : ""
      }`}
      style={at ? { top: at.top ?? undefined, minHeight: at.height } : undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className={`sticker animate-rise rounded-[12px] bg-outline p-3.5 [--sh:5px] ${onPage && spot?.where === "top" ? "border-brand" : ""}`}>
        {children}
      </div>
    </div>
  );
}
